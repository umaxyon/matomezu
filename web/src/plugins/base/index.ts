// base（ほかのプラグインが読んでよいプラグイン）: ステージ（分割・閉じる）・道具の切り替え（回転ボタンと、長押しで出すアイコン）・置くのの取り消し・ダイアログと右クリックのメニューを閉じる・ブックを開く・ページ・紙・利用者の設定（言語・スキン・キーバインド・文字の色）・標準のテーマ・スキン（ダーク・ライト）と、その既定のキーバインド。
// 機能ごとのフォルダの定義を集めて 1 つのプラグインにする。base の画面の物（base の ui）がここのコマンドを呼ぶ

import { defineBuiltin } from "../../store/plugin"
import {
  ANSWER_RECEIPT,
  ANSWER_SHEET,
  ANSWER_SHEET_ANSWER,
  ANSWER_SHEET_CONSULT_ANSWER,
  ANSWER_SHEET_CONSULT_STOP,
  ANSWER_SHEET_OPEN,
  ANSWER_SHEET_SETTLE,
  ANSWER_SHEET_WITHDRAW,
  ANSWERING_BINDER,
  ASKS_DELIVERY_REVIEW_CHECK,
  CONSULT_MARK,
  FOLLOW_CONSULT_ASK,
  FOLLOW_CONSULT_SEEN,
  INBOX_QUESTION,
  QUESTION_BY_AI,
  QUESTION_MAIL,
  QUESTION_TYPES,
  RECEIPT_DIALOG,
  SHEET_OPENED_BY_ASKER,
  SUBMITTED_SHOWN,
  TOUR_ANSWER_SHEET_OPEN,
  TOUR_ANSWER_SHEET_SUBMIT,
} from "./answer-sheet"
import {
  BIRD_KIND,
  BIRD_KIND_VALUES,
  BIRD_PALETTE,
  BIRD_PALETTE_VALUES,
  type BirdKindTable,
  type BirdPaletteTable,
} from "./birds"
import { PAGE_PAPER_COLOR, PAGE_THEME, THEME_TYPES_CHECK } from "./book-look"
import { BOOK_CREATE, BOOK_NEW, NEW_BOOK_DIALOG } from "./book-new"
import { BOOK_UPDATE, PRINT_SETTING_CHECK, TYPE_SETTING_LINES_CHECK } from "./book-settings"
import {
  CLOSE_REQUEST,
  CLOSE_REQUEST_MAIL,
  CLOSE_REQUEST_OK,
  CLOSE_REQUEST_OPEN,
  CLOSE_REQUEST_REVISE,
  CLOSE_REQUEST_WITHDRAW,
  CLOSE_WORK_CHECK,
  FOLLOW_CLOSE_REQUEST_SETTLED,
  TOUR_CLOSE_REQUEST_OPEN,
} from "./close-request"
import { CONTEXT_MENU_STATES, MENU_CLOSE, MENU_KEYS, type PRESSED_ANCHOR } from "./context-menu"
import { DIALOG_CLOSE, DIALOG_KEYS, DIALOG_SUBMIT } from "./dialog-host"
import { DIALOG_SUBMIT_WRITING, DIALOG_SUBMIT_WRITING_KEYS } from "./dialog-submit-writing"
import { EXAMPLE_COPY, EXAMPLE_COPY_OPEN, EXAMPLES_CHECK, EXAMPLES_FOLDER, SAMPLE_LOOK_LANDMARK } from "./examples"
import { HISTORY_KEYS, HISTORY_REVERT, REDO, UNDO } from "./history"
import { IMAGE_VIEW_DIALOG } from "./image-attach"
import { kit } from "./kit"
// 拡張ポイントに書き足したメソッド labelOf の型（label/index.ts の declare module）
import type {} from "./label"
import { LANDMARK, LEFT_SIDE_PANEL_LANDMARK } from "./landmark"
import {
  LEFT_SIDE_PANEL_CLOSE,
  LEFT_SIDE_PANEL_KEY_SCOPE,
  LEFT_SIDE_PANEL_KEYS,
  type LEFT_SIDE_PANEL_STATE,
  LEFT_SIDE_PANEL_STATES,
} from "./left-side-panel"
import {
  CHOOSES_PAGE_CHECK,
  DOCUMENTS,
  ENTRY_DUPLICATE,
  ENTRY_MOVE,
  ENTRY_MOVE_OVER,
  ENTRY_PURGE,
  ENTRY_REMOVE,
  ENTRY_RENAME,
  ENTRY_RESTORE,
  ENTRY_TRASH,
  FOLDER_CREATE,
  HOLDS_NOTHING,
  HOLDS_PAGE_TYPE,
  HOLDS_PAGE_TYPE_CHECK,
  LIBRARY_APPEARANCE,
  LIBRARY_ATTACHED_CHOOSE,
  LIBRARY_BOOK_NEW,
  LIBRARY_CHOOSE_CANCEL,
  LIBRARY_CHOOSE_PLACE,
  LIBRARY_CHOOSING,
  LIBRARY_COLUMNS,
  LIBRARY_CONTENTS_AROUND_KEY_SCOPE,
  LIBRARY_CONTENTS_KEY_SCOPE,
  LIBRARY_ENTRY_COPY,
  LIBRARY_ENTRY_DUPLICATE,
  LIBRARY_ENTRY_LOCK,
  LIBRARY_ENTRY_MOVE,
  LIBRARY_ENTRY_OPEN,
  LIBRARY_ENTRY_OPEN_SPLIT,
  LIBRARY_ENTRY_PASTE,
  LIBRARY_ENTRY_PASTE_CLIPBOARD,
  LIBRARY_ENTRY_REMOVE,
  LIBRARY_ENTRY_RENAME,
  LIBRARY_ENTRY_TRASH,
  LIBRARY_ENTRY_UNLOCK,
  LIBRARY_FOLDER,
  LIBRARY_FOLDER_NEW,
  LIBRARY_FOLLOW_OFF,
  LIBRARY_FOUND_KEY_SCOPE,
  LIBRARY_FOUND_PICKED,
  LIBRARY_KEY_SCOPE,
  LIBRARY_KEYS,
  LIBRARY_LIST_KEPT,
  LIBRARY_NEW_BOOK_DIALOG,
  LIBRARY_NEW_FOLDER_DIALOG,
  LIBRARY_OPEN,
  LIBRARY_PAGE_CHOOSE,
  LIBRARY_PAGE_NEW,
  LIBRARY_PICK_MOVE,
  LIBRARY_PICKED,
  LIBRARY_PLACE_OPEN,
  LIBRARY_QUERY,
  LIBRARY_REDO,
  LIBRARY_REFERENCE_ADD,
  LIBRARY_REFERENCE_CHOOSE,
  LIBRARY_REFERENCE_DELETE,
  LIBRARY_REFERENCE_PLACE,
  LIBRARY_REFERENCE_REMOVE,
  LIBRARY_REFERENCE_SOURCE,
  LIBRARY_REMOVE_DIALOG,
  LIBRARY_RENAME_DIALOG,
  LIBRARY_REVERT,
  LIBRARY_SCREEN,
  LIBRARY_SCREEN_CLOSE,
  LIBRARY_SCREEN_EXPAND,
  LIBRARY_SCREEN_KEY_SCOPE,
  LIBRARY_SCREEN_KEYS,
  LIBRARY_SYSTEM_FOLDER_OPEN,
  LIBRARY_TREE_AROUND_KEY_SCOPE,
  LIBRARY_TREE_FOLD_OR_PARENT,
  LIBRARY_TREE_KEY_SCOPE,
  LIBRARY_TREE_MOVE,
  LIBRARY_TREE_UNFOLD_OR_NEXT,
  LIBRARY_TREE_WIDTH,
  LIBRARY_UNDO,
  LIBRARY_UNFOLDED,
  LIBRARY_UNREADABLE_OPEN,
  PAGE_CREATE,
  PAGE_CREATE_OVER,
  SHOW_UNREADABLE_FOLDER,
  SHOWN_ROWS_CHECK,
  SHOWN_ROWS_COMMANDS_CHECK,
  SHOWN_UNDER_CHECK,
  TRASH_EMPTY,
  UNREADABLE_NOTICE_CLOSED,
  WORKER_BOOKS,
  WORKROOMS,
} from "./library"
import { BOOK_LOCK, BOOK_UNLOCK, ENTRY_LOCK, ENTRY_UNLOCK, LOCK, LOCKABLE_CHECK, PAGE_LOCK, PAGE_UNLOCK } from "./lock"
import type { A3, A4, A5, LETTER, TABLOID, WIDE } from "./looks"
import {
  CALM,
  DARK,
  FRUIT,
  LETTERPRESS,
  LIGHT,
  MATOMEZU_DARK_SKIN,
  MATOMEZU_LIGHT_SKIN,
  MATOMEZU_THEME,
  PAPERS,
  SIMPLE,
  STANDARD,
  STICKY,
} from "./looks"
// 拡張ポイントに書き足したフィールド shown の型（mail/shown.ts の declare module）
import type {} from "./mail"
import {
  ENTRY_MAIL,
  FOLLOW_ASK_TOLD,
  FOLLOW_MAILBOX_LIMIT,
  INBOX_AI,
  type INBOX_AI_TAB_LANDMARK,
  type INBOX_LIST_LANDMARK,
  type INBOX_PEOPLE_TAB_LANDMARK,
  type INBOX_QUESTION_TAB_LANDMARK,
  INBOX_SECTION,
  INBOX_SECTION_CHECK,
  type INBOX_TABS_LANDMARK,
  INBOX_USER,
  LETTER_WRITE_ON,
  MAIL,
  MAIL_ATTACHMENT_PLACE,
  type MAIL_BIRD_VISIT,
  type MAIL_CHECK_ALL_LANDMARK,
  type MAIL_CHECK_LANDMARK,
  MAIL_KIND_OWNER,
  MAIL_LANDMARKS,
  MAIL_LETTER,
  type MAIL_OPEN_BUTTON_LANDMARK,
  type MAIL_OPENED_LANDMARK,
  MAIL_PROPOSAL,
  MAIL_RECEIVE,
  MAIL_REMOVE,
  type MAIL_REMOVE_CHECKED_LANDMARK,
  type MAIL_ROW_LANDMARK,
  MAIL_SEEN,
  MAIL_SEND,
  type MAIL_SENDER_LINE_LANDMARK,
  MAIL_STATES,
  type MAIL_TEXT_LANDMARK,
  MAIL_TOUR,
  MAIL_VISITED,
  MAILBOX_KEY_SCOPE,
  MAILBOX_KEYS,
  MAILBOX_OPEN,
  MAILBOX_PICK_MOVE,
  type MAILBOX_PICKED,
  type MAILBOX_REVEAL,
  MAILBOX_SCREEN,
  MAILBOX_SCREEN_CLOSE,
  MAILBOX_SCREEN_EXPAND,
  type MAILBOX_TAB,
  MAILBOX_UNREAD,
  type MAILBOX_WHOLE_LANDMARK,
  OUTBOX_LETTER,
  OUTBOX_LETTER_KEEP,
  OUTBOX_LETTER_REMOVE,
  OUTBOX_LETTER_SEND,
  OUTBOX_LETTER_UNDELIVERED,
  OUTBOX_LETTER_WRITE_DIALOG,
  type OUTBOX_WRITE_LANDMARK,
  PROPOSABLE_CHECK,
  PROPOSAL_APPLY,
  PROPOSAL_APPLY_PAGE,
  PROPOSAL_ASK,
  PROPOSAL_CHECK,
  PROPOSAL_SEND,
  PROPOSAL_SETTLE,
  type QUESTION_OPEN_BUTTON_LANDMARK,
  TOUR_MAILS_MAKE,
} from "./mail"
import { MARK, MARK_ADD, MARK_READ, MARK_REMOVE } from "./mark"
import { MARKDOWN_DOCUMENT_TOKENS, SOFT_BREAK } from "./markdown"
import { type MINIMAP_DRAWN, MINIMAP_STATES } from "./minimap"
import {
  BIRD_TOOL,
  NOTE,
  NOTE_ADD,
  NOTE_EXPIRY,
  NOTE_KEYS,
  NOTE_LAST_RECIPIENT,
  NOTE_OPEN,
  NOTE_READ,
  NOTE_REMOVE,
  NOTE_SEND,
  NOTE_STAND,
  NOTE_TALKED,
  NOTE_TEXT_KEY_SCOPE,
  NOTE_UPDATE,
  RECIPIENT_PRESENT,
  TELL_AI,
} from "./note"
import { TOUR_END_ASK, TOUR_KEY_SCOPE, TOUR_KEYS, TOUR_MOVE, TOUR_RUN } from "./tour-run"
import type {
  ADD_PAGE_LANDMARK,
  BIRD_TOLD_LANDMARK,
  BIRD_TOOL_LANDMARK,
  BOOK_NAME_LANDMARK,
  FOOTER_ROW_LANDMARK,
  INBOX_AI_TAB_TO_OPEN_LANDMARK,
  INBOX_QUESTION_TAB_TO_OPEN_LANDMARK,
  LIBRARY_NEW_LANDMARK,
  NOTE_DIRECT_TAB_LANDMARK,
  NOTE_HAND_BY_ADMIN_LANDMARK,
  NOTE_HAND_DIRECT_LANDMARK,
  NOTE_PRACTICE_RECIPIENT_LANDMARK,
  NOTE_SEND_BUTTON_LANDMARK,
  OPENED_MENU_LANDMARK,
  PAGE_TABS_LANDMARK,
  RIGHT_PRESS_MENU_LANDMARK,
  STAGE_PAGE_LANDMARK,
  TELL_STAND_LANDMARK,
  TOOL_SWITCH_LANDMARK,
  TOOL_SWITCH_TO_BIRD_LANDMARK,
  TOOLBOX_LANDMARK,
  TOUR_MAIL_CLOSE_OK_LANDMARK,
  TOUR_MAIL_OPEN_LANDMARK,
  TOUR_MAIL_ROW_LANDMARK,
  UNDO_REDO_LANDMARK,
} from "./usage-tour"
import {
  PAGE_TOUR,
  PAGE_TOUR_BOOK_MAKE,
  PAGE_TOUR_LANDMARKS,
  PRESS_LANDMARKS,
  TOUR_BOOK,
  TOUR_EXAMPLES_CHECK,
  TOUR_PICTURE,
  USAGE_TOUR,
  USAGE_TOUR_CHECK,
  USAGE_TOURS_DIALOG,
  USAGE_TOURS_OPEN,
} from "./usage-tour"
import { WAIT_NUDGE, WAIT_NUDGE_ANSWERED, WAIT_NUDGE_MAIL } from "./wait-nudge"

export type { NoteRequestChoice, NoteRequestOffer, QuickActions, QuickPerform } from "./note"

import { AI_COLORS_CHECK, TRUNCATED_FIX_CHECK } from "./ai-look"
import { ART_EDIT_DIALOG, ART_TOKENS } from "./art"
import { DRAWS_CONNECTOR_CHECK, LAST_CONNECTOR } from "./connect"
import {
  AI_DRAWN_CHECK,
  AI_FIELDS_OUTLINE_CHECK,
  AI_WRITTEN,
  BINDER_DELETE,
  BINDER_DELETE_DIALOG,
  BINDER_DUPLICATE,
  BINDER_DUPLICATE_COMMAND,
  BINDER_MOVE,
  BINDER_OPEN,
  BINDER_REMOVE,
  BINDER_SETTINGS,
  BINDER_SETTINGS_DIALOG,
  BINDER_SETTINGS_OPENED,
  BINDER_UPDATE,
  BOOK_SETTINGS,
  NEW_PAGE_DIALOG,
  PAGE_ADD,
  PAGE_ADD_AFTER,
  PAGE_BOOK_SETTINGS,
  PAGE_BOOK_SETTINGS_DIALOG,
  PAGE_DELETE,
  PAGE_DELETE_DIALOG,
  PAGE_DUPLICATE,
  PAGE_DUPLICATE_COMMAND,
  PAGE_MOVE,
  PAGE_NEW,
  PAGE_NEW_IN_FOLDER,
  PAGE_OPEN,
  PAGE_REMOVE,
  PAGE_SETTINGS,
  PAGE_SETTINGS_OF,
  PAGE_STAYS,
  PAGE_UPDATE,
  PAGES_UPDATE,
  REFERENCE_ADD,
  REFERENCE_DELETE,
  REFERENCE_MOVE,
  REFERENCE_OPEN,
  REFERENCE_REMOVE,
  REFERENCE_SOURCE,
  TYPE_SETTINGS_DIALOG,
  VARIABLE_PAGES,
} from "./pages"
import {
  ADMIN_BOOK,
  ADMIN_BOOK_PERMISSION,
  ADMIN_MARK,
  ADMIN_SET,
  AI_JOIN_GUIDE_DIALOG,
  AI_JOIN_GUIDE_OPEN,
  CONTEXT_SCALE,
  FOLLOW_ADMIN_BOOK,
  FOLLOW_HANDOFF_GONE,
  FOLLOW_WORK_CHANGED,
  FOLLOW_WORK_ENDED,
  FOLLOW_WORK_RENAMED,
  FOLLOW_WORKROOM_BOOK,
  JOIN_REQUEST_DIALOG,
  LISTED_WORKROOMS_SETTING,
  NOTIFY_ADMIN_CHANGE,
  OPEN_BUTTON,
  PARTICIPANT,
  PARTICIPANT_ACCEPT,
  PARTICIPANT_ALIVE,
  PARTICIPANT_CANCEL,
  PARTICIPANT_DECLINE,
  PARTICIPANT_JOIN_DIALOG,
  PARTICIPANT_MODEL,
  PARTICIPANT_REJOIN,
  PARTICIPANT_REMOVE,
  PARTICIPANT_REQUEST,
  PARTICIPANT_WELCOME_DIALOG,
  PENDING_MESSAGE_DIALOG,
  PERMISSION_ASK_DIALOG,
  REFRESH_ASK,
  REFRESH_REQUEST,
  SESSION_RENAME,
  TOOL_DENIED_DIALOG,
  TOUR_AI_MAKE,
  WAIT_ALLOW,
  WORK_SUBJECTS_CHECK,
  WORKER_BOOK,
  WORKER_PAGE_ADD,
  WORKER_PAGE_TITLE,
  WORKROOM,
  WORKROOM_ADD,
  WORKROOM_REMOVE,
  WORKROOM_UPDATE,
} from "./participant"
import { FAMILY_TITLE_CHECK, ON_SLIDE_CHECK, PROP_NAMES_CHECK } from "./place"
import { SERVICE_ICON } from "./service-icon"

export { CLOSE_REQUEST, okayedReaderIn, okayedToClose, READS_OKAYED_CLOSE_REQUESTS } from "./close-request"
export { type ConnectArgs, type Side, sideVertex, vertexAt } from "./connect"
export { batchesAfter, type ImageBatch } from "./image-attach"
export { workEnded } from "./participant"

import { DEVELOPER_LOG } from "./developer-log"
import {
  DRAWN_CHECK,
  MEASURES_STATES,
  PRINT,
  PRINT_KEYS,
  type PRINT_MEASURES,
  PRINT_PREVIEW_BACKGROUND,
  PRINT_PREVIEW_BOOK_NAME,
  PRINT_PREVIEW_FIT,
  PRINT_PREVIEW_FLOW,
  PRINT_PREVIEW_OF,
  PRINT_PREVIEW_OPEN,
  PRINT_PREVIEW_ORDER,
  PRINT_PREVIEW_PAGE_NAME,
  PRINT_PREVIEW_SETTING_CHECK,
  PRINT_PREVIEW_SHEET_NUMBERS,
  PRINT_PREVIEW_STATES,
  PRINT_PREVIEW_UPDATE,
  type PRINT_READY_STATE,
} from "./print-preview"
import {
  RIGHT_SIDE_PANEL_CLOSE,
  RIGHT_SIDE_PANEL_KEY_SCOPE,
  RIGHT_SIDE_PANEL_KEYS,
  RIGHT_SIDE_PANEL_OPEN,
  type RIGHT_SIDE_PANEL_STATE,
  RIGHT_SIDE_PANEL_STATES,
} from "./right-side-panel"
import {
  SCRAP,
  SCRAP_CUT,
  SCRAP_CUT_COMMAND,
  SCRAP_CUT_DIALOG,
  SCRAP_FRAME_CHECK,
  type SCRAP_LOOK,
  SCRAP_LOOK_DIALOG,
  SCRAP_LOOK_OPEN,
  SCRAP_LOOK_STATES,
  SCRAP_OPEN_ORIGINAL,
  SCRAP_REMOVE,
  SCRAP_REMOVE_ASK,
  SCRAP_REMOVE_DIALOG,
  SCRAP_TRAY,
} from "./scrap"
import { SCREEN_RECORD, SCREEN_RECORD_ADD } from "./screen-record"
import { SCROLL_SURFACE_STATES, type SURFACE_ASK, type SURFACE_SEEN } from "./scroll-surface"
import {
  type SEARCH_AT_STATE,
  type SEARCH_CLOSE,
  SEARCH_COMMANDS,
  SEARCH_KEY_SCOPE,
  SEARCH_KEYS,
  type SEARCH_NEXT,
  type SEARCH_OPEN,
  type SEARCH_OPEN_BOOK,
  type SEARCH_OPEN_REPLACE,
  type SEARCH_PICK_STATE,
  type SEARCH_PREVIOUS,
  type SEARCH_REPLACE_ALL,
  SEARCH_REPLACE_CHECK,
  type SEARCH_REPLACE_ONE,
  type SEARCH_STATE,
  SEARCH_STATES,
  TEXT_REPLACE,
} from "./search"
import {
  AVATAR,
  ENABLED_PLUGINS,
  KEYS,
  LANG,
  OPTION_TITLES_CHECK,
  SETTINGS_DIALOG,
  SETTINGS_OPEN,
  SETTINGS_SET,
  SETTINGS_SET_COMMAND,
  SKIN,
  UI_MAPPING_CHANGES,
  USER_NAME,
} from "./settings"
import {
  BACKGROUND_EDIT,
  BACKGROUND_END,
  BACKGROUND_HIDE_CONTENT,
  BACKGROUND_TOGGLE,
  BINDER_BACKGROUND_LAID,
  BINDER_BACKGROUND_LAY_SET,
  type CONTENT_HIDDEN,
  PAGE_OPEN_SPLIT,
  type PRINT_AREAS_HIDDEN,
  STAGE_CLOSE,
  STAGE_SPLIT,
  STAGE_STATES,
  STAGE_UNSPLIT,
  STAGE_WIDEN,
  type WIDE_STAGE,
} from "./stage"
import { REVEAL_REQUEST_STATES, type REVEALING_STATE } from "./stand"
import {
  EMOJI_SET,
  EMOJI_SET_NOTO,
  TEXT_ASSIST_OPEN,
  TEXT_ASSIST_STATE,
  TEXT_COLORS,
  THEME_MARKER_COLOR_CHECK,
  THEME_TEXT_COLORS_CHECK,
  USER_EMOJI_SET,
  USER_TEXT_COLORS,
} from "./text"
import {
  HELD_PICKER,
  TOOL_PICKER,
  TOOL_PICKER_CLOSE,
  TOOL_PICKER_HOLD,
  TOOL_PICKER_KEYS,
  TOOL_SET,
} from "./tool-picker"
import { BIRD_BACK, HAND_TOOL, SELECT_BIRD_TOOLS, SELECT_TOOL, TOOL_BEFORE_BIRD, TOOL_NEXT } from "./tool-switch"
// 拡張ポイントに書き足したフィールド toolbox の型（toolbox.ts の declare module）
import type {} from "./toolbox"
import { PLACES_ON_RELEASE, STAGE_CANCEL, TOOLBOX_KEYS } from "./toolbox"
import { UPDATE_CHECK } from "./update"
import { WIDE_SEARCH_KEYS, WIDE_SEARCH_MODE, WIDE_SEARCH_TOGGLE, WIDE_SEARCH_WORDS_KEY_SCOPE } from "./wide-search"
import {
  BOOK_SCREEN_CLOSE,
  BOOK_SCREEN_DEF,
  COVERERS,
  MAXIMIZERS,
  ONE_SCREEN,
  SCREEN_CANCEL,
  SCREEN_CANCEL_KEYS,
  SCREEN_FLASH,
  SCREEN_TOGGLE,
  SPLIT_BACK,
  SPLIT_ROWS,
} from "./window"
import { ZOOM_FIT, ZOOM_IN, ZOOM_KEYS, ZOOM_OUT, ZOOM_RESET, ZOOM_WHEEL } from "./zoom"

export {
  type AiBrokenWord,
  type AiColors,
  type AiFix,
  type AiOverlap,
  type AiTruncated,
  aiBrokenWordsOfPage,
  aiColorsOfPage,
  aiColorsWithin,
  aiDrawnPropsOfPage,
  aiOverlapsOfPage,
  aiTruncatedOfPage,
  binderBackgroundShownToAi,
  brokenWordsOf,
  itemAiBrokenWords,
  itemAiColors,
  itemAiOverlaps,
  itemAiTruncated,
  NO_AI_BROKEN_WORDS,
  NO_AI_COLORS,
  NO_AI_OVERLAPS,
  NO_AI_TRUNCATED,
  NO_PAGE_BACKGROUND,
  NO_TRUNCATED_FIX,
  NOT_TRUNCATED,
  type PageBackground,
  type PaintRoles,
  type PresentationPaint,
  pageBackgroundShownToAi,
  pageBackgroundTextsOf,
  pageShownToAi,
  presentationAiColors,
  type ShownLines,
  slideAiBrokenWords,
  slideAiTruncated,
  type Truncated,
} from "./ai-look"
export {
  ANSWER_RECEIPT,
  ANSWER_SHEET,
  type AnswerReceipt,
  type AnswerReceiptRow,
  type AnswerSheet,
  type AskedState,
  answerSheetOpened,
  answerSheetOpenReadsSubjects,
  askedPages,
  askedStateOf,
  type ConsultCopy,
  type ConsultStage,
  consultCopyOf,
  consultStage,
  INBOX_QUESTION,
  isAnswerReceipt,
  latestReceipt,
  latestSheet,
  NO_ANSWER,
  NO_ANSWER_RECEIPT,
  NO_ANSWER_SHEET,
  NO_ASKED_PAGES,
  NO_CONSULT,
  NO_PROBLEM,
  NOT_CONSULT_ANNOTATION,
  type OpenedSheet,
  type SheetConsult,
  type SheetOrReceipt,
  type SheetReply,
  sheetTakesAnswers,
} from "./answer-sheet"
export {
  ART_LOOK,
  ART_TOKENS,
  type ArtProps,
  artLayout,
  defineArt,
  type FigureLayout,
  FigureSizeSchema,
  figureLayout,
  figureParts,
  figureSized,
  minWrap,
  type Picture,
  type PictureElement,
  type PicturePart,
} from "./art"
export { ASSET_ID, ASSET_MIME_TYPES, type PageFromFile, type PutAsset } from "./assets"
// 鳥の種類と配色の列挙（ほかのプラグインが、鳥と配色の値の id を持つ所に印 enumRef を付ける）
export { BIRD_KIND, BIRD_KIND_TSUNAGIDORI, BIRD_PALETTE } from "./birds"
export {
  DIAGRAM_THEME_TYPE,
  DOCUMENT_THEME_TYPE,
  PAGE_PAPER_COLOR,
  PAGE_THEME,
  resolveTokens,
  themeFits,
  themesFor,
} from "./book-look"
export { createBookIn } from "./book-new"
export type { PageContext, SettingReader } from "./book-settings"
export { NO_HOLDER, pageContext, settingValue } from "./book-settings"
export {
  type CalloutKind,
  type Callouts,
  CalloutsSchema,
  calloutsInput,
  MAX_CALLOUT_TEXT_LENGTH,
  MAX_CALLOUT_TITLE_LENGTH,
  MAX_CALLOUTS,
} from "./callouts"
// 貼り付けのコマンドが写しを読む所（ほかのプラグインの貼り付けのコマンドも使う）
export { pasteFromClipboard, windowClipIn } from "./clip-paste"
// 作例の形（ページのタイプのプラグインが、定義の examples に書く）
export { type ExampleDef, examplePage, examplesOf, renamedRefs } from "./examples"
// HTML の原文を読む（HTML のページが使う。追加プラグインには matomezu から出す）
export {
  type HtmlDocument,
  type HtmlElement,
  type HtmlNode,
  type HtmlText,
  parseHtml,
  visibleTextOf,
} from "./html"
export {
  type BackyardBookEdit,
  backyardBookIn,
  backyardEntryIn,
  backyardPageMetasIn,
  type EntryStanding,
  entryStandingOf,
  freePageTitleIn,
  inShownUnderBackyard,
  MY_WORKDESK,
  NO_ROW_TITLE,
  NO_SYSTEM_FOLDER,
  NOT_IN_LIBRARY,
  NOT_TITLED,
  orderedBackyard,
  replacementBook,
  type ShownChildRow,
  type ShownRow,
  type ShownRowsDef,
  shownBackyardsOf,
  systemFolderIn,
  withBackyardBook,
} from "./library"
export { PAPER_IDS } from "./looks"
// 郵便を 1 通足す（ほかのプラグインが、自分の種類の郵便を送るのに使う。MAIL を宛先か writes に書き、writes なら ctx を mailNumbered に通す。
// 読む物は、レコードが対象なら reads に readsMailSender、書庫が対象なら readsSubjects に MAIL_SENDER_SUBJECTS）
export {
  MAIL,
  MAIL_SENDER_SUBJECTS,
  type Mail,
  mailAdded,
  mailNumbered,
  type NewMail,
  OUTBOX_LETTER_WRITE_DIALOG,
  onOffText,
  PROPOSAL_ASK,
  type ProposedChange,
  type ProposedFollow,
  type ProposedText,
  packedForMail,
  proposable,
  proposableSettings,
  proposedChange,
  READS_MAIL_SENDER_ROOMS,
  readsMailSender,
  workroomNameIn,
} from "./mail"
// Markdown の原文を読む・描いた文書が使う物（ほかのプラグインが使う。追加プラグインには matomezu から出す）
export {
  drawsMarkdownImage,
  MARKDOWN_DOCUMENT_TOKENS,
  MARKDOWN_PANE_MODES,
  type MarkdownAlign,
  type MarkdownBlock,
  type MarkdownCheck,
  type MarkdownDocument,
  type MarkdownFootnote,
  type MarkdownInline,
  type MarkdownListItem,
  type MarkdownPaneMode,
  type MarkdownRange,
  type MarkdownRun,
  type MarkdownTableCell,
  NO_CHARACTER_REFERENCE,
  NO_PART,
  parseMarkdown,
  readCharacterReference,
  SOFT_BREAK,
  type SoftBreak,
  softBreakOf,
  sourceOffsetOf,
  splitWords,
  visiblePartOf,
  visibleTextIn,
  type WordFinder,
  type WordLink,
  type WordMatch,
  type WordPiece,
  wordLinksOf,
} from "./markdown"
// 拡張ポイントに書き足した物の型（定義を書くプラグインが使う。追加プラグインには matomezu から出す）
export { itemMinimapMarks, type MinimapMark, NOT_DRAWN, outlineMinimapMark } from "./minimap"
export {
  OUTLINE_FORMS,
  OUTLINE_RULES,
  type Outline,
  type OutlineForm,
  type OutlineRule,
  outlineTextInset,
} from "./outline"
export type { PageProblem } from "./pages"
export {
  AI_WRITTEN,
  type AiDrawn,
  type AiDrawnDef,
  type AiDrawnPage,
  type AiFieldOutline,
  type AiFieldsOutlineDef,
  type AiOutlinedPage,
  addPageIn,
  aiDrawnOfPage,
  fieldItemOf,
  type NewPageArgs,
  type NewPageResult,
  NO_AI_DRAWN,
  type NotWritten,
  occursOnce,
  PAGE_BOOK_SETTINGS_DIALOG,
  type PageBookSettingsArgs,
  type PageFieldsWay,
  pageAddedTo,
  pageFieldsWay,
  pageTypeShapes,
  TYPE_SETTINGS_DIALOG,
  typeSettingsCommand,
  wholeTextFields,
  withFieldsOutlined,
} from "./pages"
export {
  AFTER_SWITCH,
  type AfterSwitch,
  type AiJoinedPage,
  type AiWorkLibrary,
  adminWorkroom,
  adminWorkroomIn,
  aiProgramOf,
  aiUiText,
  type BriefingPart,
  birdCopyNow,
  type ContextGauge,
  type ContextScale,
  contextGauge,
  type FoundWorkerBook,
  handoffDueIn,
  instructionsIn,
  isAdminActor,
  isAdminActorIn,
  isChosenAdminWorkroomIn,
  isWorkroomPage,
  JOINED_MESSAGE,
  joinedBriefingIn,
  leftTitleIn,
  modelText,
  myWorkdeskIn,
  NO_ADMIN_BOOK,
  NO_AI_UI,
  NO_BRANCH,
  NO_CONTEXT_USE,
  NO_EFFORT,
  NO_MODEL,
  NO_OCCUPANT,
  NO_WORKER_BOOK,
  NOT_CALLED,
  NOT_REQUESTED,
  NOT_STALLED,
  openChoiceIn,
  PARTICIPANT,
  type Presence,
  READS_ADMIN,
  READS_WORKROOM_KEYS,
  showRefusalIn,
  TourAISchema,
  WORKER_BOOK_OWNER,
  WORKROOM,
  type WorkerBookEdit,
  type WorkroomPage,
  type WorkroomRow,
  type WorkroomState,
  withBackyardPages,
  withWorkerBook,
  withWorkroomBook,
  workerBookReadsOf,
  workroomActivitiesFrom,
  workroomIn,
  workroomWorkFrom,
  workTitleIn,
} from "./participant"
// 置く計算と文字（ほかのプラグインが使う。追加プラグインには matomezu から出す）
export type {
  Axis,
  DrawnPath,
  Edges,
  Frame,
  Gap,
  GrowFrom,
  PartRect,
  PortArea,
  PortPart,
  Ports,
  SlideScale,
  Stretch,
  TangleScore,
} from "./place"
export {
  adaptPage,
  aiPlacedOf,
  aiPlacedOfPage,
  alignPadding,
  allRectsOf,
  apart,
  CANNOT_PLACE,
  CANNOT_RESIZE,
  CHILD_AREA,
  childOrigin,
  commitChildren,
  edgePoint,
  edgesFit,
  endOwners,
  evenGap,
  extentOf,
  figureResizable,
  figureResized,
  figureStretchedBy,
  findShapeOnPage,
  followConnectors,
  frameAround,
  frameOf,
  freeSpotIn,
  type GrowRule,
  type GrowSides,
  gapOf,
  growKindOf,
  grownArea,
  growOf,
  inPaper,
  isUntangled,
  itemAiPlaced,
  itemPropsArgsShape,
  itemSize,
  keepApart,
  LEN,
  minSize,
  NEST_PADDING,
  NO_AI_PLACED,
  NO_EXTENT,
  NO_FIGURE,
  NO_FRAME,
  NO_GROW,
  NO_SHAPE_DEF,
  NO_SIZE,
  NO_SPOT,
  nearestEdge,
  newClash,
  nextItemId,
  ON_SLIDE_ITEMS,
  PLACE_OFFSET,
  pageArea,
  paperSize,
  passes,
  pathTangle,
  pathTextSizes,
  pickLeastTangled,
  placeChild,
  placedAt,
  placedItemsShapes,
  placedSize,
  placeItem,
  portAreasOf,
  rectsOf,
  removeItems,
  replaceAnywhere,
  replaceChild,
  replacePushing,
  replaceShapeOnPage,
  replaceShapePushing,
  resizedBy,
  roomOf,
  runsAlongAnyEdge,
  runsAlongEdge,
  SLIDE_SCALED_ITEMS,
  STRETCH_BOTH,
  segmentsCross,
  segmentThroughRect,
  settleChildren,
  settledShape,
  settleEdges,
  shapeContentOf,
  shapeDefOf,
  shapeDialogsOf,
  shapeFigureOf,
  shapePropsArgsShape,
  shapeThemeFits,
  sheetAt,
  shownRects,
  sizedTo,
  slideAiPlaced,
  slideFigureOf,
  slideFigureResized,
  slideFigureStretchedBy,
  slideMinOf,
  slideOffsetOf,
  slidePlaceSize,
  slideResized,
  slideScaleOf,
  slideSettled,
  slideTooSmall,
  startPropsOf,
  stretchOf,
  tangleScore,
  tidyPage,
  toData,
  tooClose,
  unpinPage,
  widenForCaption,
  writesSize,
} from "./place"
export type { PrintSheets, SheetPurpose } from "./print-preview"
export {
  breakShift,
  printSheetsOf,
  sheetShapes,
  sheetsOfShape,
} from "./print-preview"
export type { RightSidePanelOpen } from "./right-side-panel"
export {
  SCRAP_AREA_AI,
  SCRAP_SCALE_MAX,
  SCRAP_SCALE_TOO_SMALL,
  type Scrap,
  ScrapSchema,
  scrapAreaRange,
  scrapScaleFits,
  scrapScaleForWidth,
  scrapScaleMin,
  scrapSize,
  wholeScrapOf,
} from "./scrap"
export { keepPoint, type SurfaceLayout } from "./scroll-surface"
export type { PieceEdits, SearchableDef, SearchChange, SearchEdit, SearchPiece } from "./search"
export {
  type ItemSearchDef,
  innerOfPiece,
  itemsSearch,
  ownedPiece,
  ownerOfPiece,
  type PropsChange,
  pageTextOf,
  shapesText,
} from "./search"
export { NO_SERVICE_ICON, SERVICE_ICON, type ServiceIcon, type ServiceIconGroup, serviceIconOf } from "./service-icon"
export { NO_AVATAR } from "./settings"
export { MAX_SNIPPET_LENGTH, MAX_SNIPPETS, type Snippets, SnippetsSchema, snippetsInput } from "./snippets"
export { BINDER_BACKGROUND_LAID, binderBackgroundLaidOf } from "./stage"
export {
  type BranchFacts,
  type StallFacts,
  type WorktreeSide,
  workroomGoOnNudgeFrom,
  workroomMergeNudgeFrom,
  workroomStallFrom,
  worktreeNudgeFrom,
} from "./stall"
// スタンドがアンカーとの間に空けるすき間（スタンドに並べて浮かべる物が、同じすき間を空ける）
export { STAND_GAP } from "./stand"
export type { Font, Weight } from "./text"
export {
  AlignSchema,
  BLOCK_RULE,
  type Block,
  type BlockLines,
  BlockLinesSchema,
  type BlockLook,
  BlockSchema,
  type BlocksLayout,
  BODY_MAX,
  type BodyColumn,
  blockColumn,
  blockSides,
  blocksLabel,
  blocksLayout,
  blocksPlaceWidth,
  blocksText,
  blockWidthAfter,
  bodyColumn,
  bodyHeight,
  bodyLines,
  bodyMinWidth,
  bodyText,
  bodyWidthAfter,
  type CaptionBodyLayout,
  type CaptionBodyProps,
  captionBodyEmpty,
  captionBodyHeight,
  captionBodyLabel,
  captionBodyLayout,
  captionBodyText,
  captionBodyTruncated,
  captionFullWidth,
  captionTextWidth,
  captionTruncated,
  clampLines,
  clampRich,
  type Decoration,
  EMPTY_LINE,
  emojiFileName,
  emojiGlyph,
  FULL_WIDTH,
  graphemes,
  headWidth,
  joinedRich,
  type LaidBlock,
  type LineHead,
  mayHaveEmoji,
  NEWLINE_MARK,
  PLACE_LINES,
  PLAIN_HEAD,
  parseRich,
  plainOf,
  plainText,
  type RichLine,
  type RichMarks,
  type Run,
  richText,
  richWidth,
  singleBlockWidth,
  stringifyRich,
  TEXT_LOOK,
  textAssistCommand,
  textColorId,
  textColorRef,
  textColorVarName,
  textNew,
  textPatch,
  textProps,
  textWidth,
  wrap,
  wrapRich,
} from "./text"
export {
  SPOTS_FIT,
  TOUR_SPOTS_AI_DESCRIPTION,
  type TourEndActionId,
  type TourEndArgs,
  TourEndArgsSchema,
  type TourSpot,
  TourSpotsSchema,
  tourSpotsRefused,
  tourViewsAIDescription,
} from "./tour-run"
export { lastMade, NOT_MADE, TourDataArgsSchema } from "./usage-tour"
// プラグインに公開する共通の処理（utils。ビルトインプラグインもここから使う）
export * from "./utils"
export { waitNudgesAnsweredFrom, workroomWaitNudgeFrom } from "./wait-nudge"
// 巣箱のコマンド（ほかのプラグインが、その絵を巣箱のボタンに借りる）
export { BELOW_CALLER, SCREEN_TOGGLE } from "./window"
export { isZoomWheel, nextZoomStep, wheelScale } from "./zoom"

export const BASE = defineBuiltin(
  kit.plugin({
    actions: [
      PAGE_ADD,
      PAGE_UPDATE,
      TEXT_REPLACE,
      PAGE_MOVE,
      PAGE_DUPLICATE,
      BINDER_UPDATE,
      BINDER_MOVE,
      BINDER_DUPLICATE,
      BINDER_REMOVE,
      REFERENCE_ADD,
      REFERENCE_MOVE,
      REFERENCE_REMOVE,
      PAGES_UPDATE,
      PAGE_REMOVE,
      PAGE_LOCK,
      PAGE_UNLOCK,
      BOOK_UPDATE,
      BOOK_LOCK,
      BOOK_UNLOCK,
      ENTRY_LOCK,
      ENTRY_UNLOCK,
      BOOK_CREATE,
      WORKER_PAGE_ADD,
      REFRESH_REQUEST,
      WAIT_ALLOW,
      FOLDER_CREATE,
      ENTRY_MOVE,
      ENTRY_MOVE_OVER,
      ENTRY_RENAME,
      ENTRY_DUPLICATE,
      ENTRY_REMOVE,
      LIBRARY_REFERENCE_ADD,
      LIBRARY_REFERENCE_REMOVE,
      PAGE_CREATE,
      EXAMPLE_COPY,
      PAGE_TOUR_BOOK_MAKE,
      PAGE_CREATE_OVER,
      ENTRY_TRASH,
      ENTRY_RESTORE,
      ENTRY_PURGE,
      TRASH_EMPTY,
      LIBRARY_REVERT,
      SETTINGS_SET,
      HISTORY_REVERT,
      NOTE_ADD,
      NOTE_UPDATE,
      NOTE_READ,
      NOTE_TALKED,
      NOTE_REMOVE,
      MAIL_SEND,
      TOUR_MAILS_MAKE,
      MAIL_SEEN,
      MAIL_VISITED,
      MAIL_ATTACHMENT_PLACE,
      MAIL_REMOVE,
      MAIL_RECEIVE,
      OUTBOX_LETTER_SEND,
      OUTBOX_LETTER_UNDELIVERED,
      OUTBOX_LETTER_KEEP,
      OUTBOX_LETTER_REMOVE,
      SCRAP_CUT,
      SCRAP_REMOVE,
      PROPOSAL_SEND,
      PROPOSAL_ASK,
      PROPOSAL_CHECK,
      PROPOSAL_APPLY,
      PROPOSAL_APPLY_PAGE,
      PROPOSAL_SETTLE,
      ANSWER_SHEET_OPEN,
      TOUR_ANSWER_SHEET_OPEN,
      TOUR_ANSWER_SHEET_SUBMIT,
      ANSWER_SHEET_ANSWER,
      ANSWER_SHEET_SETTLE,
      ANSWER_SHEET_WITHDRAW,
      ANSWER_SHEET_CONSULT_ANSWER,
      ANSWER_SHEET_CONSULT_STOP,
      CLOSE_REQUEST_OPEN,
      TOUR_CLOSE_REQUEST_OPEN,
      CLOSE_REQUEST_WITHDRAW,
      CLOSE_REQUEST_OK,
      CLOSE_REQUEST_REVISE,
      SCREEN_RECORD_ADD,
      WAIT_NUDGE,
      WAIT_NUDGE_ANSWERED,
      MARK_ADD,
      MARK_READ,
      MARK_REMOVE,
      PRINT_PREVIEW_UPDATE,
      PARTICIPANT_REQUEST,
      PARTICIPANT_MODEL,
      PARTICIPANT_REJOIN,
      TOUR_AI_MAKE,
      PARTICIPANT_ACCEPT,
      PARTICIPANT_DECLINE,
      PARTICIPANT_CANCEL,
      PARTICIPANT_REMOVE,
      REFRESH_ASK,
      WORKROOM_ADD,
      WORKROOM_UPDATE,
      WORKROOM_REMOVE,
      ADMIN_SET,
    ],
    settings: [
      PAGE_THEME,
      PAGE_PAPER_COLOR,
      PRINT_PREVIEW_FLOW,
      PRINT_PREVIEW_ORDER,
      PRINT_PREVIEW_SHEET_NUMBERS,
      PRINT_PREVIEW_BOOK_NAME,
      PRINT_PREVIEW_PAGE_NAME,
      PRINT_PREVIEW_BACKGROUND,
      BINDER_BACKGROUND_LAID,
    ],
    userSettings: [
      USER_NAME,
      AVATAR,
      LANG,
      SKIN,
      KEYS,
      USER_TEXT_COLORS,
      USER_EMOJI_SET,
      TOOL_PICKER_HOLD,
      NOTE_EXPIRY,
      MAILBOX_UNREAD,
      PARTICIPANT_ALIVE,
      CONTEXT_SCALE,
      SESSION_RENAME,
      OPEN_BUTTON,
      LISTED_WORKROOMS_SETTING,
      ENABLED_PLUGINS,
      UI_MAPPING_CHANGES,
      SOFT_BREAK,
      SHOW_UNREADABLE_FOLDER,
      UPDATE_CHECK,
      DEVELOPER_LOG,
    ],
    themes: [STANDARD, STICKY, SIMPLE, MATOMEZU_THEME, CALM, LETTERPRESS, FRUIT],
    // いくつものプラグインの物が名指して（borrowedTokens）共に使うテーマキー: シェイプの絵（art）と、描いたマークダウンの文書（markdown）
    tokens: [...ART_TOKENS, ...MARKDOWN_DOCUMENT_TOKENS],
    enums: [BIRD_KIND, BIRD_PALETTE, EMOJI_SET, INBOX_SECTION, LANDMARK, SERVICE_ICON, TOUR_PICTURE, USAGE_TOUR],
    // 受信トレイの区分は、この並びでタブに出る。鳥の種類と配色は、この並びで選ぶ所に出る
    enumValues: [
      ...BIRD_KIND_VALUES,
      ...BIRD_PALETTE_VALUES,
      EMOJI_SET_NOTO,
      INBOX_QUESTION,
      INBOX_AI,
      INBOX_USER,
      LEFT_SIDE_PANEL_LANDMARK,
      SAMPLE_LOOK_LANDMARK,
      ...MAIL_LANDMARKS,
      MAIL_TOUR,
      ...PAGE_TOUR_LANDMARKS,
      ...PRESS_LANDMARKS,
      PAGE_TOUR,
    ],
    papers: PAPERS,
    textColors: TEXT_COLORS,
    skins: [DARK, LIGHT, MATOMEZU_LIGHT_SKIN, MATOMEZU_DARK_SKIN],
    tools: [SELECT_TOOL, HAND_TOOL, BIRD_TOOL],
    toolSets: [SELECT_BIRD_TOOLS],
    permissions: [
      LOCK,
      WORKER_BOOK,
      WORKER_PAGE_TITLE,
      HOLDS_NOTHING,
      HOLDS_PAGE_TYPE,
      ANSWERING_BINDER,
      QUESTION_BY_AI,
      CONSULT_MARK,
      SHEET_OPENED_BY_ASKER,
      AI_WRITTEN,
      RECIPIENT_PRESENT,
      PAGE_STAYS,
      ADMIN_BOOK_PERMISSION,
      MAIL_KIND_OWNER,
    ],
    annotations: [NOTE, MARK],
    systemFolders: [DOCUMENTS, WORKROOMS, SCRAP_TRAY, EXAMPLES_FOLDER],
    backyards: [WORKER_BOOKS, ADMIN_BOOK, TOUR_BOOK],
    followSteps: [
      FOLLOW_WORKROOM_BOOK,
      FOLLOW_ADMIN_BOOK,
      NOTIFY_ADMIN_CHANGE,
      FOLLOW_WORK_ENDED,
      FOLLOW_WORK_RENAMED,
      FOLLOW_HANDOFF_GONE,
      FOLLOW_WORK_CHANGED,
      FOLLOW_CLOSE_REQUEST_SETTLED,
      FOLLOW_MAILBOX_LIMIT,
      FOLLOW_ASK_TOLD,
      FOLLOW_CONSULT_ASK,
      FOLLOW_CONSULT_SEEN,
    ],
    mails: [MAIL_LETTER, MAIL_PROPOSAL, QUESTION_MAIL, CLOSE_REQUEST_MAIL, WAIT_NUDGE_MAIL],
    subjects: [
      WORKROOM,
      PARTICIPANT,
      ADMIN_MARK,
      MAIL,
      OUTBOX_LETTER,
      SCRAP,
      ANSWER_SHEET,
      ANSWER_RECEIPT,
      CLOSE_REQUEST,
      SCREEN_RECORD,
    ],
    screens: [BOOK_SCREEN_DEF, LIBRARY_SCREEN, MAILBOX_SCREEN],
    screenArrangements: [ONE_SCREEN, SPLIT_ROWS],
    checks: [
      CHOOSES_PAGE_CHECK,
      DRAWS_CONNECTOR_CHECK,
      PROP_NAMES_CHECK,
      SCRAP_FRAME_CHECK,
      FAMILY_TITLE_CHECK,
      LOCKABLE_CHECK,
      WORK_SUBJECTS_CHECK,
      CLOSE_WORK_CHECK,
      PRINT_PREVIEW_SETTING_CHECK,
      PRINT_SETTING_CHECK,
      DRAWN_CHECK,
      TYPE_SETTING_LINES_CHECK,
      OPTION_TITLES_CHECK,
      PROPOSABLE_CHECK,
      THEME_TEXT_COLORS_CHECK,
      THEME_MARKER_COLOR_CHECK,
      THEME_TYPES_CHECK,
      INBOX_SECTION_CHECK,
      SHOWN_UNDER_CHECK,
      HOLDS_PAGE_TYPE_CHECK,
      SHOWN_ROWS_CHECK,
      SHOWN_ROWS_COMMANDS_CHECK,
      EXAMPLES_CHECK,
      USAGE_TOUR_CHECK,
      TOUR_EXAMPLES_CHECK,
      AI_DRAWN_CHECK,
      AI_FIELDS_OUTLINE_CHECK,
      SEARCH_REPLACE_CHECK,
      AI_COLORS_CHECK,
      TRUNCATED_FIX_CHECK,
      ASKS_DELIVERY_REVIEW_CHECK,
      ON_SLIDE_CHECK,
    ],
    normalizeSteps: [VARIABLE_PAGES],
    irreversibleTypes: [QUESTION_TYPES],
    commands: [
      TEXT_ASSIST_OPEN,
      EXAMPLE_COPY_OPEN,
      SCRAP_CUT_COMMAND,
      SCRAP_OPEN_ORIGINAL,
      BOOK_NEW,
      SCREEN_TOGGLE,
      BOOK_SCREEN_CLOSE,
      SPLIT_BACK,
      SCREEN_CANCEL,
      PAGE_OPEN_SPLIT,
      STAGE_SPLIT,
      STAGE_UNSPLIT,
      STAGE_CLOSE,
      STAGE_WIDEN,
      BACKGROUND_TOGGLE,
      BACKGROUND_EDIT,
      BACKGROUND_END,
      BACKGROUND_HIDE_CONTENT,
      BINDER_BACKGROUND_LAY_SET,
      TOOL_NEXT,
      TOOL_SET,
      TOOL_PICKER,
      TOOL_PICKER_CLOSE,
      ZOOM_IN,
      ZOOM_OUT,
      ZOOM_RESET,
      ZOOM_FIT,
      ZOOM_WHEEL,
      STAGE_CANCEL,
      BIRD_BACK,
      DIALOG_SUBMIT,
      DIALOG_SUBMIT_WRITING,
      DIALOG_CLOSE,
      MENU_CLOSE,
      PAGE_NEW,
      BINDER_OPEN,
      REFERENCE_OPEN,
      REFERENCE_SOURCE,
      REFERENCE_DELETE,
      BINDER_SETTINGS,
      BINDER_SETTINGS_OPENED,
      BINDER_DUPLICATE_COMMAND,
      BINDER_DELETE,
      PAGE_OPEN,
      PAGE_ADD_AFTER,
      PAGE_DUPLICATE_COMMAND,
      PAGE_DELETE,
      PAGE_SETTINGS,
      PAGE_SETTINGS_OF,
      PAGE_BOOK_SETTINGS,
      BOOK_SETTINGS,
      SETTINGS_SET_COMMAND,
      SETTINGS_OPEN,
      UNDO,
      REDO,
      LIBRARY_UNDO,
      LIBRARY_REDO,
      LIBRARY_ENTRY_OPEN,
      LIBRARY_ENTRY_OPEN_SPLIT,
      LIBRARY_REFERENCE_SOURCE,
      LIBRARY_REFERENCE_DELETE,
      LIBRARY_REFERENCE_PLACE,
      LIBRARY_REFERENCE_CHOOSE,
      LIBRARY_PAGE_CHOOSE,
      LIBRARY_ATTACHED_CHOOSE,
      LIBRARY_CHOOSE_PLACE,
      LIBRARY_CHOOSE_CANCEL,
      LIBRARY_BOOK_NEW,
      LIBRARY_OPEN,
      LIBRARY_SCREEN_CLOSE,
      LIBRARY_UNREADABLE_OPEN,
      LIBRARY_PLACE_OPEN,
      LIBRARY_SYSTEM_FOLDER_OPEN,
      SCRAP_LOOK_OPEN,
      SCRAP_REMOVE_ASK,
      LIBRARY_SCREEN_EXPAND,
      MAILBOX_OPEN,
      MAILBOX_PICK_MOVE,
      TOUR_MOVE,
      TOUR_END_ASK,
      USAGE_TOURS_OPEN,
      AI_JOIN_GUIDE_OPEN,
      MAILBOX_SCREEN_CLOSE,
      MAILBOX_SCREEN_EXPAND,
      LIBRARY_FOLDER_NEW,
      LIBRARY_PAGE_NEW,
      PAGE_NEW_IN_FOLDER,
      LIBRARY_ENTRY_RENAME,
      LIBRARY_ENTRY_LOCK,
      LIBRARY_ENTRY_UNLOCK,
      LIBRARY_ENTRY_TRASH,
      LIBRARY_ENTRY_REMOVE,
      LIBRARY_ENTRY_COPY,
      LIBRARY_ENTRY_PASTE,
      LIBRARY_ENTRY_PASTE_CLIPBOARD,
      LIBRARY_ENTRY_DUPLICATE,
      ENTRY_MAIL,
      LETTER_WRITE_ON,
      LIBRARY_ENTRY_MOVE,
      LIBRARY_TREE_MOVE,
      LIBRARY_TREE_FOLD_OR_PARENT,
      LIBRARY_TREE_UNFOLD_OR_NEXT,
      LIBRARY_PICK_MOVE,
      TELL_AI,
      NOTE_OPEN,
      NOTE_SEND,
      RIGHT_SIDE_PANEL_CLOSE,
      RIGHT_SIDE_PANEL_OPEN,
      LEFT_SIDE_PANEL_CLOSE,
      WIDE_SEARCH_TOGGLE,
      PRINT_PREVIEW_OPEN,
      PRINT_PREVIEW_OF,
      PRINT_PREVIEW_FIT,
      PRINT,
      ...SEARCH_COMMANDS,
    ],
    dialogs: [
      NEW_PAGE_DIALOG,
      ART_EDIT_DIALOG,
      PAGE_DELETE_DIALOG,
      BINDER_SETTINGS_DIALOG,
      BINDER_DELETE_DIALOG,
      SCRAP_CUT_DIALOG,
      SCRAP_LOOK_DIALOG,
      SCRAP_REMOVE_DIALOG,
      OUTBOX_LETTER_WRITE_DIALOG,
      IMAGE_VIEW_DIALOG,
      PAGE_BOOK_SETTINGS_DIALOG,
      TYPE_SETTINGS_DIALOG,
      NEW_BOOK_DIALOG,
      LIBRARY_NEW_BOOK_DIALOG,
      LIBRARY_NEW_FOLDER_DIALOG,
      LIBRARY_RENAME_DIALOG,
      LIBRARY_REMOVE_DIALOG,
      SETTINGS_DIALOG,
      USAGE_TOURS_DIALOG,
      AI_JOIN_GUIDE_DIALOG,
      JOIN_REQUEST_DIALOG,
      PARTICIPANT_JOIN_DIALOG,
      PARTICIPANT_WELCOME_DIALOG,
      PENDING_MESSAGE_DIALOG,
      PERMISSION_ASK_DIALOG,
      TOOL_DENIED_DIALOG,
      RECEIPT_DIALOG,
    ],
    libraryAppearances: [LIBRARY_APPEARANCE],
    pluginStates: [
      TOOL_BEFORE_BIRD,
      SUBMITTED_SHOWN,
      ...SEARCH_STATES,
      LAST_CONNECTOR,
      ...RIGHT_SIDE_PANEL_STATES,
      ...LEFT_SIDE_PANEL_STATES,
      MAXIMIZERS,
      COVERERS,
      TOUR_RUN,
      SCREEN_FLASH,
      LIBRARY_FOLDER,
      LIBRARY_PICKED,
      LIBRARY_CHOOSING,
      LIBRARY_FOUND_PICKED,
      LIBRARY_COLUMNS,
      LIBRARY_UNFOLDED,
      LIBRARY_QUERY,
      LIBRARY_LIST_KEPT,
      LIBRARY_TREE_WIDTH,
      LIBRARY_FOLLOW_OFF,
      UNREADABLE_NOTICE_CLOSED,
      ...REVEAL_REQUEST_STATES,
      TEXT_ASSIST_STATE,
      ...PRINT_PREVIEW_STATES,
      ...MEASURES_STATES,
      ...STAGE_STATES,
      ...MINIMAP_STATES,
      ...SCROLL_SURFACE_STATES,
      ...SCRAP_LOOK_STATES,
      PLACES_ON_RELEASE,
      ...MAIL_STATES,
      NOTE_LAST_RECIPIENT,
      NOTE_STAND,
      ...CONTEXT_MENU_STATES,
      HELD_PICKER,
      WIDE_SEARCH_MODE,
    ],
    keyScopes: [
      RIGHT_SIDE_PANEL_KEY_SCOPE,
      LEFT_SIDE_PANEL_KEY_SCOPE,
      SEARCH_KEY_SCOPE,
      WIDE_SEARCH_WORDS_KEY_SCOPE,
      NOTE_TEXT_KEY_SCOPE,
      LIBRARY_KEY_SCOPE,
      LIBRARY_SCREEN_KEY_SCOPE,
      LIBRARY_TREE_KEY_SCOPE,
      LIBRARY_CONTENTS_KEY_SCOPE,
      LIBRARY_TREE_AROUND_KEY_SCOPE,
      LIBRARY_CONTENTS_AROUND_KEY_SCOPE,
      LIBRARY_FOUND_KEY_SCOPE,
      MAILBOX_KEY_SCOPE,
      TOUR_KEY_SCOPE,
    ],
    keys: [
      ...TOOLBOX_KEYS,
      ...TOUR_KEYS,
      ...TOOL_PICKER_KEYS,
      ...ZOOM_KEYS,
      ...DIALOG_KEYS,
      ...DIALOG_SUBMIT_WRITING_KEYS,
      ...MENU_KEYS,
      ...HISTORY_KEYS,
      ...LIBRARY_KEYS,
      ...LIBRARY_SCREEN_KEYS,
      ...MAILBOX_KEYS,
      ...RIGHT_SIDE_PANEL_KEYS,
      ...LEFT_SIDE_PANEL_KEYS,
      ...SCREEN_CANCEL_KEYS,
      ...PRINT_KEYS,
      ...SEARCH_KEYS,
      ...WIDE_SEARCH_KEYS,
      ...NOTE_KEYS,
    ],
  }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface SettingTable {
    "@matomezu/base:page-theme": typeof PAGE_THEME
    "@matomezu/base:page-paper-color": typeof PAGE_PAPER_COLOR
    "@matomezu/base:print-preview-flow": typeof PRINT_PREVIEW_FLOW
    "@matomezu/base:binder-background-laid": typeof BINDER_BACKGROUND_LAID
    "@matomezu/base:print-preview-order": typeof PRINT_PREVIEW_ORDER
    "@matomezu/base:print-preview-sheet-numbers": typeof PRINT_PREVIEW_SHEET_NUMBERS
    "@matomezu/base:print-preview-book-name": typeof PRINT_PREVIEW_BOOK_NAME
    "@matomezu/base:print-preview-page-name": typeof PRINT_PREVIEW_PAGE_NAME
    "@matomezu/base:print-preview-background": typeof PRINT_PREVIEW_BACKGROUND
  }
  interface UserSettingTable {
    "@matomezu/base:lang": typeof LANG
    "@matomezu/base:tool-picker-hold": typeof TOOL_PICKER_HOLD
    "@matomezu/base:note-expiry": typeof NOTE_EXPIRY
    "@matomezu/base:mailbox-unread": typeof MAILBOX_UNREAD
    "@matomezu/base:participant-alive": typeof PARTICIPANT_ALIVE
    "@matomezu/base:context-scale": typeof CONTEXT_SCALE
    "@matomezu/base:update-check": typeof UPDATE_CHECK
    "@matomezu/base:developer-log": typeof DEVELOPER_LOG
    "@matomezu/base:user-name": typeof USER_NAME
    "@matomezu/base:avatar": typeof AVATAR
    "@matomezu/base:session-rename": typeof SESSION_RENAME
    "@matomezu/base:open-button": typeof OPEN_BUTTON
    "@matomezu/base:listed-workrooms": typeof LISTED_WORKROOMS_SETTING
    "@matomezu/base:soft-break": typeof SOFT_BREAK
    "@matomezu/base:enabled-plugins": typeof ENABLED_PLUGINS
    "@matomezu/base:ui-mapping-changes": typeof UI_MAPPING_CHANGES
    "@matomezu/base:show-unreadable-folder": typeof SHOW_UNREADABLE_FOLDER
    "@matomezu/base:skin": typeof SKIN
    "@matomezu/base:keys": typeof KEYS
    "@matomezu/base:text-colors": typeof USER_TEXT_COLORS
    "@matomezu/base:emoji-set": typeof USER_EMOJI_SET
  }
  interface EnumTable {
    "@matomezu/base:bird-kind": typeof BIRD_KIND
    "@matomezu/base:bird-palette": typeof BIRD_PALETTE
    "@matomezu/base:emoji-set": typeof EMOJI_SET
    "@matomezu/base:inbox-section": typeof INBOX_SECTION
    "@matomezu/base:landmark": typeof LANDMARK
    "@matomezu/base:service-icon": typeof SERVICE_ICON
    "@matomezu/base:tour-picture": typeof TOUR_PICTURE
    "@matomezu/base:usage-tour": typeof USAGE_TOUR
  }
  interface EnumValueTable extends BirdKindTable, BirdPaletteTable {
    "@matomezu/base:emoji-set-noto": typeof EMOJI_SET_NOTO
    "@matomezu/base:inbox-question": typeof INBOX_QUESTION
    "@matomezu/base:inbox-ai": typeof INBOX_AI
    "@matomezu/base:left-side-panel": typeof LEFT_SIDE_PANEL_LANDMARK
    "@matomezu/base:sample-look": typeof SAMPLE_LOOK_LANDMARK
    "@matomezu/base:mailbox-whole": typeof MAILBOX_WHOLE_LANDMARK
    "@matomezu/base:inbox-tabs": typeof INBOX_TABS_LANDMARK
    "@matomezu/base:inbox-list": typeof INBOX_LIST_LANDMARK
    "@matomezu/base:mail-opened": typeof MAIL_OPENED_LANDMARK
    "@matomezu/base:inbox-question-tab": typeof INBOX_QUESTION_TAB_LANDMARK
    "@matomezu/base:outbox-write": typeof OUTBOX_WRITE_LANDMARK
    "@matomezu/base:inbox-ai-tab": typeof INBOX_AI_TAB_LANDMARK
    "@matomezu/base:inbox-people-tab": typeof INBOX_PEOPLE_TAB_LANDMARK
    "@matomezu/base:mail-row": typeof MAIL_ROW_LANDMARK
    "@matomezu/base:mail-check": typeof MAIL_CHECK_LANDMARK
    "@matomezu/base:mail-check-all": typeof MAIL_CHECK_ALL_LANDMARK
    "@matomezu/base:mail-remove-checked": typeof MAIL_REMOVE_CHECKED_LANDMARK
    "@matomezu/base:mail-sender-line": typeof MAIL_SENDER_LINE_LANDMARK
    "@matomezu/base:mail-text": typeof MAIL_TEXT_LANDMARK
    "@matomezu/base:mail-open-button": typeof MAIL_OPEN_BUTTON_LANDMARK
    "@matomezu/base:question-open-button": typeof QUESTION_OPEN_BUTTON_LANDMARK
    "@matomezu/base:mail-tour": typeof MAIL_TOUR
    "@matomezu/base:page-tour": typeof PAGE_TOUR
    "@matomezu/base:library-new": typeof LIBRARY_NEW_LANDMARK
    "@matomezu/base:stage-page": typeof STAGE_PAGE_LANDMARK
    "@matomezu/base:tool-switch": typeof TOOL_SWITCH_LANDMARK
    "@matomezu/base:tool-switch-to-bird": typeof TOOL_SWITCH_TO_BIRD_LANDMARK
    "@matomezu/base:note-send": typeof NOTE_SEND_BUTTON_LANDMARK
    "@matomezu/base:note-direct-tab": typeof NOTE_DIRECT_TAB_LANDMARK
    "@matomezu/base:note-hand-by-admin": typeof NOTE_HAND_BY_ADMIN_LANDMARK
    "@matomezu/base:note-practice-recipient": typeof NOTE_PRACTICE_RECIPIENT_LANDMARK
    "@matomezu/base:note-hand-direct": typeof NOTE_HAND_DIRECT_LANDMARK
    "@matomezu/base:inbox-question-tab-to-open": typeof INBOX_QUESTION_TAB_TO_OPEN_LANDMARK
    "@matomezu/base:inbox-ai-tab-to-open": typeof INBOX_AI_TAB_TO_OPEN_LANDMARK
    "@matomezu/base:tour-mail-row": typeof TOUR_MAIL_ROW_LANDMARK
    "@matomezu/base:tour-mail-open": typeof TOUR_MAIL_OPEN_LANDMARK
    "@matomezu/base:tour-mail-close-ok": typeof TOUR_MAIL_CLOSE_OK_LANDMARK
    "@matomezu/base:book-name": typeof BOOK_NAME_LANDMARK
    "@matomezu/base:toolbox": typeof TOOLBOX_LANDMARK
    "@matomezu/base:undo-redo": typeof UNDO_REDO_LANDMARK
    "@matomezu/base:bird-tool": typeof BIRD_TOOL_LANDMARK
    "@matomezu/base:bird-told": typeof BIRD_TOLD_LANDMARK
    "@matomezu/base:tell-stand": typeof TELL_STAND_LANDMARK
    "@matomezu/base:page-tabs": typeof PAGE_TABS_LANDMARK
    "@matomezu/base:footer-row": typeof FOOTER_ROW_LANDMARK
    "@matomezu/base:add-page": typeof ADD_PAGE_LANDMARK
    "@matomezu/base:opened-menu": typeof OPENED_MENU_LANDMARK
    "@matomezu/base:right-press-menu": typeof RIGHT_PRESS_MENU_LANDMARK
    "@matomezu/base:inbox-user": typeof INBOX_USER
  }
  interface ActionTable {
    "@matomezu/base:book-create": typeof BOOK_CREATE
    "@matomezu/base:worker-page-add": typeof WORKER_PAGE_ADD
    "@matomezu/base:refresh-request": typeof REFRESH_REQUEST
    "@matomezu/base:wait-allow": typeof WAIT_ALLOW
    "@matomezu/base:page-add": typeof PAGE_ADD
    "@matomezu/base:book-update": typeof BOOK_UPDATE
    "@matomezu/base:page-update": typeof PAGE_UPDATE
    "@matomezu/base:text-replace": typeof TEXT_REPLACE
    "@matomezu/base:page-move": typeof PAGE_MOVE
    "@matomezu/base:page-duplicate": typeof PAGE_DUPLICATE
    "@matomezu/base:binder-update": typeof BINDER_UPDATE
    "@matomezu/base:binder-move": typeof BINDER_MOVE
    "@matomezu/base:binder-duplicate": typeof BINDER_DUPLICATE
    "@matomezu/base:binder-remove": typeof BINDER_REMOVE
    "@matomezu/base:reference-add": typeof REFERENCE_ADD
    "@matomezu/base:reference-move": typeof REFERENCE_MOVE
    "@matomezu/base:reference-remove": typeof REFERENCE_REMOVE
    "@matomezu/base:pages-update": typeof PAGES_UPDATE
    "@matomezu/base:page-remove": typeof PAGE_REMOVE
    "@matomezu/base:page-lock": typeof PAGE_LOCK
    "@matomezu/base:page-unlock": typeof PAGE_UNLOCK
    "@matomezu/base:book-lock": typeof BOOK_LOCK
    "@matomezu/base:book-unlock": typeof BOOK_UNLOCK
    "@matomezu/base:entry-lock": typeof ENTRY_LOCK
    "@matomezu/base:entry-unlock": typeof ENTRY_UNLOCK
    "@matomezu/base:folder-create": typeof FOLDER_CREATE
    "@matomezu/base:entry-move": typeof ENTRY_MOVE
    "@matomezu/base:entry-move-over": typeof ENTRY_MOVE_OVER
    "@matomezu/base:entry-rename": typeof ENTRY_RENAME
    "@matomezu/base:entry-duplicate": typeof ENTRY_DUPLICATE
    "@matomezu/base:entry-remove": typeof ENTRY_REMOVE
    "@matomezu/base:library-reference-add": typeof LIBRARY_REFERENCE_ADD
    "@matomezu/base:library-reference-remove": typeof LIBRARY_REFERENCE_REMOVE
    "@matomezu/base:page-create": typeof PAGE_CREATE
    "@matomezu/base:example-copy": typeof EXAMPLE_COPY
    "@matomezu/base:page-tour-book-make": typeof PAGE_TOUR_BOOK_MAKE
    "@matomezu/base:page-create-over": typeof PAGE_CREATE_OVER
    "@matomezu/base:entry-trash": typeof ENTRY_TRASH
    "@matomezu/base:entry-restore": typeof ENTRY_RESTORE
    "@matomezu/base:entry-purge": typeof ENTRY_PURGE
    "@matomezu/base:library-revert": typeof LIBRARY_REVERT
    "@matomezu/base:trash-empty": typeof TRASH_EMPTY
    "@matomezu/base:settings-set": typeof SETTINGS_SET
    "@matomezu/base:history-revert": typeof HISTORY_REVERT
    "@matomezu/base:note-add": typeof NOTE_ADD
    "@matomezu/base:note-update": typeof NOTE_UPDATE
    "@matomezu/base:note-read": typeof NOTE_READ
    "@matomezu/base:note-talked": typeof NOTE_TALKED
    "@matomezu/base:note-remove": typeof NOTE_REMOVE
    "@matomezu/base:mail-send": typeof MAIL_SEND
    "@matomezu/base:tour-mails-make": typeof TOUR_MAILS_MAKE
    "@matomezu/base:mail-seen": typeof MAIL_SEEN
    "@matomezu/base:mail-visited": typeof MAIL_VISITED
    "@matomezu/base:mail-attachment-place": typeof MAIL_ATTACHMENT_PLACE
    "@matomezu/base:mail-remove": typeof MAIL_REMOVE
    "@matomezu/base:mail-receive": typeof MAIL_RECEIVE
    "@matomezu/base:outbox-letter-send": typeof OUTBOX_LETTER_SEND
    "@matomezu/base:outbox-letter-undelivered": typeof OUTBOX_LETTER_UNDELIVERED
    "@matomezu/base:outbox-letter-keep": typeof OUTBOX_LETTER_KEEP
    "@matomezu/base:outbox-letter-remove": typeof OUTBOX_LETTER_REMOVE
    "@matomezu/base:scrap-cut": typeof SCRAP_CUT
    "@matomezu/base:scrap-remove": typeof SCRAP_REMOVE
    "@matomezu/base:proposal-send": typeof PROPOSAL_SEND
    "@matomezu/base:proposal-ask": typeof PROPOSAL_ASK
    "@matomezu/base:proposal-check": typeof PROPOSAL_CHECK
    "@matomezu/base:proposal-apply": typeof PROPOSAL_APPLY
    "@matomezu/base:proposal-apply-page": typeof PROPOSAL_APPLY_PAGE
    "@matomezu/base:proposal-settle": typeof PROPOSAL_SETTLE
    "@matomezu/base:answer-sheet-open": typeof ANSWER_SHEET_OPEN
    "@matomezu/base:tour-answer-sheet-open": typeof TOUR_ANSWER_SHEET_OPEN
    "@matomezu/base:tour-answer-sheet-submit": typeof TOUR_ANSWER_SHEET_SUBMIT
    "@matomezu/base:answer-sheet-answer": typeof ANSWER_SHEET_ANSWER
    "@matomezu/base:answer-sheet-settle": typeof ANSWER_SHEET_SETTLE
    "@matomezu/base:answer-sheet-withdraw": typeof ANSWER_SHEET_WITHDRAW
    "@matomezu/base:answer-sheet-consult-answer": typeof ANSWER_SHEET_CONSULT_ANSWER
    "@matomezu/base:answer-sheet-consult-stop": typeof ANSWER_SHEET_CONSULT_STOP
    "@matomezu/base:close-request-open": typeof CLOSE_REQUEST_OPEN
    "@matomezu/base:tour-close-request-open": typeof TOUR_CLOSE_REQUEST_OPEN
    "@matomezu/base:close-request-withdraw": typeof CLOSE_REQUEST_WITHDRAW
    "@matomezu/base:close-request-ok": typeof CLOSE_REQUEST_OK
    "@matomezu/base:close-request-revise": typeof CLOSE_REQUEST_REVISE
    "@matomezu/base:screen-record-add": typeof SCREEN_RECORD_ADD
    "@matomezu/base:wait-nudge": typeof WAIT_NUDGE
    "@matomezu/base:wait-nudge-answered": typeof WAIT_NUDGE_ANSWERED
    "@matomezu/base:mark-add": typeof MARK_ADD
    "@matomezu/base:mark-read": typeof MARK_READ
    "@matomezu/base:mark-remove": typeof MARK_REMOVE
    "@matomezu/base:print-preview-update": typeof PRINT_PREVIEW_UPDATE
    "@matomezu/base:participant-request": typeof PARTICIPANT_REQUEST
    "@matomezu/base:participant-model": typeof PARTICIPANT_MODEL
    "@matomezu/base:participant-rejoin": typeof PARTICIPANT_REJOIN
    "@matomezu/base:tour-ai-make": typeof TOUR_AI_MAKE
    "@matomezu/base:participant-accept": typeof PARTICIPANT_ACCEPT
    "@matomezu/base:participant-decline": typeof PARTICIPANT_DECLINE
    "@matomezu/base:participant-cancel": typeof PARTICIPANT_CANCEL
    "@matomezu/base:participant-remove": typeof PARTICIPANT_REMOVE
    "@matomezu/base:refresh-ask": typeof REFRESH_ASK
    "@matomezu/base:workroom-add": typeof WORKROOM_ADD
    "@matomezu/base:workroom-update": typeof WORKROOM_UPDATE
    "@matomezu/base:workroom-remove": typeof WORKROOM_REMOVE
    "@matomezu/base:admin-set": typeof ADMIN_SET
  }
  interface ThemeTable {
    "@matomezu/base:calm": typeof CALM
    "@matomezu/base:letterpress": typeof LETTERPRESS
    "@matomezu/base:fruit": typeof FRUIT
    "@matomezu/base:standard": typeof STANDARD
    "@matomezu/base:sticky": typeof STICKY
    "@matomezu/base:simple": typeof SIMPLE
    "@matomezu/base:matomezu": typeof MATOMEZU_THEME
  }
  interface PermissionTable {
    "@matomezu/base:lock": typeof LOCK
    "@matomezu/base:worker-book": typeof WORKER_BOOK
    "@matomezu/base:page-stays": typeof PAGE_STAYS
    "@matomezu/base:worker-page-title": typeof WORKER_PAGE_TITLE
    "@matomezu/base:answering-binder": typeof ANSWERING_BINDER
    "@matomezu/base:question-by-ai": typeof QUESTION_BY_AI
    "@matomezu/base:consult-mark": typeof CONSULT_MARK
    "@matomezu/base:sheet-opened-by-asker": typeof SHEET_OPENED_BY_ASKER
    "@matomezu/base:ai-written": typeof AI_WRITTEN
    "@matomezu/base:recipient-present": typeof RECIPIENT_PRESENT
    "@matomezu/base:holds-nothing": typeof HOLDS_NOTHING
    "@matomezu/base:holds-page-type": typeof HOLDS_PAGE_TYPE
    "@matomezu/base:admin-book": typeof ADMIN_BOOK_PERMISSION
    "@matomezu/base:mail-kind-owner": typeof MAIL_KIND_OWNER
  }
  interface AnnotationTable {
    "@matomezu/base:note": typeof NOTE
    "@matomezu/base:mark": typeof MARK
  }
  interface SystemFolderTable {
    "@matomezu/base:documents": typeof DOCUMENTS
    "@matomezu/base:workrooms": typeof WORKROOMS
    "@matomezu/base:scrap-tray": typeof SCRAP_TRAY
    "@matomezu/base:examples": typeof EXAMPLES_FOLDER
  }
  interface BackyardTable {
    "@matomezu/base:worker-books": typeof WORKER_BOOKS
    "@matomezu/base:admin-book": typeof ADMIN_BOOK
    "@matomezu/base:tour-book": typeof TOUR_BOOK
  }
  interface ScreenTable {
    "@matomezu/base:book-screen": typeof BOOK_SCREEN_DEF
    "@matomezu/base:library-screen": typeof LIBRARY_SCREEN
    "@matomezu/base:mailbox-screen": typeof MAILBOX_SCREEN
  }
  interface ScreenArrangementTable {
    "@matomezu/base:one-screen": typeof ONE_SCREEN
    "@matomezu/base:split-rows": typeof SPLIT_ROWS
  }
  interface SubjectTable {
    "@matomezu/base:workroom": typeof WORKROOM
    "@matomezu/base:participant": typeof PARTICIPANT
    "@matomezu/base:admin-mark": typeof ADMIN_MARK
    "@matomezu/base:mail": typeof MAIL
    "@matomezu/base:outbox-letter": typeof OUTBOX_LETTER
    "@matomezu/base:scrap": typeof SCRAP
    "@matomezu/base:answer-sheet": typeof ANSWER_SHEET
    "@matomezu/base:answer-receipt": typeof ANSWER_RECEIPT
    "@matomezu/base:close-request": typeof CLOSE_REQUEST
    "@matomezu/base:screen-record": typeof SCREEN_RECORD
  }
  interface MailTable {
    "@matomezu/base:letter": typeof MAIL_LETTER
    "@matomezu/base:proposal": typeof MAIL_PROPOSAL
    "@matomezu/base:question-mail": typeof QUESTION_MAIL
    "@matomezu/base:close-request-mail": typeof CLOSE_REQUEST_MAIL
    "@matomezu/base:wait-nudge": typeof WAIT_NUDGE_MAIL
  }
  interface ToolTable {
    "@matomezu/base:select": typeof SELECT_TOOL
    "@matomezu/base:hand": typeof HAND_TOOL
    "@matomezu/base:bird": typeof BIRD_TOOL
  }
  interface ToolSetTable {
    "@matomezu/base:select-bird": typeof SELECT_BIRD_TOOLS
  }
  interface SkinTable {
    "@matomezu/base:dark": typeof DARK
    "@matomezu/base:light": typeof LIGHT
    "@matomezu/base:matomezu-light": typeof MATOMEZU_LIGHT_SKIN
    "@matomezu/base:matomezu-dark": typeof MATOMEZU_DARK_SKIN
  }
  interface TextColorTable {
    "@matomezu/base:success": (typeof TEXT_COLORS)[0]
    "@matomezu/base:info": (typeof TEXT_COLORS)[1]
    "@matomezu/base:warn": (typeof TEXT_COLORS)[2]
    "@matomezu/base:error": (typeof TEXT_COLORS)[3]
  }
  interface PaperTable {
    "@matomezu/base:a5": typeof A5
    "@matomezu/base:a4": typeof A4
    "@matomezu/base:a3": typeof A3
    "@matomezu/base:letter": typeof LETTER
    "@matomezu/base:tabloid": typeof TABLOID
    "@matomezu/base:ratio-16x9": typeof WIDE
  }
  interface CommandTable {
    "@matomezu/base:book-new": typeof BOOK_NEW
    "@matomezu/base:scrap-cut": typeof SCRAP_CUT_COMMAND
    "@matomezu/base:scrap-open-original": typeof SCRAP_OPEN_ORIGINAL
    "@matomezu/base:undo": typeof UNDO
    "@matomezu/base:redo": typeof REDO
    "@matomezu/base:library-undo": typeof LIBRARY_UNDO
    "@matomezu/base:library-redo": typeof LIBRARY_REDO
    "@matomezu/base:library-entry-open": typeof LIBRARY_ENTRY_OPEN
    "@matomezu/base:example-copy-open": typeof EXAMPLE_COPY_OPEN
    "@matomezu/base:library-entry-open-split": typeof LIBRARY_ENTRY_OPEN_SPLIT
    "@matomezu/base:library-reference-source": typeof LIBRARY_REFERENCE_SOURCE
    "@matomezu/base:library-reference-delete": typeof LIBRARY_REFERENCE_DELETE
    "@matomezu/base:library-reference-place": typeof LIBRARY_REFERENCE_PLACE
    "@matomezu/base:library-reference-choose": typeof LIBRARY_REFERENCE_CHOOSE
    "@matomezu/base:library-page-choose": typeof LIBRARY_PAGE_CHOOSE
    "@matomezu/base:library-attached-choose": typeof LIBRARY_ATTACHED_CHOOSE
    "@matomezu/base:library-choose-place": typeof LIBRARY_CHOOSE_PLACE
    "@matomezu/base:library-choose-cancel": typeof LIBRARY_CHOOSE_CANCEL
    "@matomezu/base:library-book-new": typeof LIBRARY_BOOK_NEW
    "@matomezu/base:library-open": typeof LIBRARY_OPEN
    "@matomezu/base:library-screen-close": typeof LIBRARY_SCREEN_CLOSE
    "@matomezu/base:mailbox-open": typeof MAILBOX_OPEN
    "@matomezu/base:mailbox-pick-move": typeof MAILBOX_PICK_MOVE
    "@matomezu/base:tour-move": typeof TOUR_MOVE
    "@matomezu/base:tour-end-ask": typeof TOUR_END_ASK
    "@matomezu/base:usage-tours-open": typeof USAGE_TOURS_OPEN
    "@matomezu/base:ai-join-guide-open": typeof AI_JOIN_GUIDE_OPEN
    "@matomezu/base:mailbox-screen-close": typeof MAILBOX_SCREEN_CLOSE
    "@matomezu/base:mailbox-screen-expand": typeof MAILBOX_SCREEN_EXPAND
    "@matomezu/base:library-unreadable-open": typeof LIBRARY_UNREADABLE_OPEN
    "@matomezu/base:library-place-open": typeof LIBRARY_PLACE_OPEN
    "@matomezu/base:library-system-folder-open": typeof LIBRARY_SYSTEM_FOLDER_OPEN
    "@matomezu/base:scrap-look-open": typeof SCRAP_LOOK_OPEN
    "@matomezu/base:scrap-remove-ask": typeof SCRAP_REMOVE_ASK
    "@matomezu/base:text-assist-open": typeof TEXT_ASSIST_OPEN
    "@matomezu/base:library-screen-expand": typeof LIBRARY_SCREEN_EXPAND
    "@matomezu/base:library-folder-new": typeof LIBRARY_FOLDER_NEW
    "@matomezu/base:library-page-new": typeof LIBRARY_PAGE_NEW
    "@matomezu/base:page-new-in-folder": typeof PAGE_NEW_IN_FOLDER
    "@matomezu/base:library-entry-rename": typeof LIBRARY_ENTRY_RENAME
    "@matomezu/base:library-entry-lock": typeof LIBRARY_ENTRY_LOCK
    "@matomezu/base:library-entry-unlock": typeof LIBRARY_ENTRY_UNLOCK
    "@matomezu/base:library-entry-move": typeof LIBRARY_ENTRY_MOVE
    "@matomezu/base:library-tree-move": typeof LIBRARY_TREE_MOVE
    "@matomezu/base:library-tree-fold-or-parent": typeof LIBRARY_TREE_FOLD_OR_PARENT
    "@matomezu/base:library-tree-unfold-or-next": typeof LIBRARY_TREE_UNFOLD_OR_NEXT
    "@matomezu/base:library-pick-move": typeof LIBRARY_PICK_MOVE
    "@matomezu/base:library-entry-trash": typeof LIBRARY_ENTRY_TRASH
    "@matomezu/base:library-entry-remove": typeof LIBRARY_ENTRY_REMOVE
    "@matomezu/base:library-entry-duplicate": typeof LIBRARY_ENTRY_DUPLICATE
    "@matomezu/base:library-entry-copy": typeof LIBRARY_ENTRY_COPY
    "@matomezu/base:entry-mail": typeof ENTRY_MAIL
    "@matomezu/base:letter-write-on": typeof LETTER_WRITE_ON
    "@matomezu/base:library-entry-paste": typeof LIBRARY_ENTRY_PASTE
    "@matomezu/base:library-entry-paste-clipboard": typeof LIBRARY_ENTRY_PASTE_CLIPBOARD
    "@matomezu/base:screen-toggle": typeof SCREEN_TOGGLE
    "@matomezu/base:book-screen-close": typeof BOOK_SCREEN_CLOSE
    "@matomezu/base:split-back": typeof SPLIT_BACK
    "@matomezu/base:screen-cancel": typeof SCREEN_CANCEL
    "@matomezu/base:stage-split": typeof STAGE_SPLIT
    "@matomezu/base:stage-unsplit": typeof STAGE_UNSPLIT
    "@matomezu/base:stage-close": typeof STAGE_CLOSE
    "@matomezu/base:stage-widen": typeof STAGE_WIDEN
    "@matomezu/base:background-toggle": typeof BACKGROUND_TOGGLE
    "@matomezu/base:background-edit": typeof BACKGROUND_EDIT
    "@matomezu/base:background-end": typeof BACKGROUND_END
    "@matomezu/base:background-hide-content": typeof BACKGROUND_HIDE_CONTENT
    "@matomezu/base:binder-background-lay-set": typeof BINDER_BACKGROUND_LAY_SET
    "@matomezu/base:tool-next": typeof TOOL_NEXT
    "@matomezu/base:tool-set": typeof TOOL_SET
    "@matomezu/base:tool-picker": typeof TOOL_PICKER
    "@matomezu/base:tool-picker-close": typeof TOOL_PICKER_CLOSE
    "@matomezu/base:zoom-in": typeof ZOOM_IN
    "@matomezu/base:zoom-out": typeof ZOOM_OUT
    "@matomezu/base:zoom-reset": typeof ZOOM_RESET
    "@matomezu/base:zoom-fit": typeof ZOOM_FIT
    "@matomezu/base:zoom-wheel": typeof ZOOM_WHEEL
    "@matomezu/base:stage-cancel": typeof STAGE_CANCEL
    "@matomezu/base:bird-back": typeof BIRD_BACK
    "@matomezu/base:dialog-submit": typeof DIALOG_SUBMIT
    "@matomezu/base:dialog-submit-writing": typeof DIALOG_SUBMIT_WRITING
    "@matomezu/base:dialog-close": typeof DIALOG_CLOSE
    "@matomezu/base:menu-close": typeof MENU_CLOSE
    "@matomezu/base:page-new": typeof PAGE_NEW
    "@matomezu/base:page-open": typeof PAGE_OPEN
    "@matomezu/base:binder-open": typeof BINDER_OPEN
    "@matomezu/base:reference-open": typeof REFERENCE_OPEN
    "@matomezu/base:reference-source": typeof REFERENCE_SOURCE
    "@matomezu/base:reference-delete": typeof REFERENCE_DELETE
    "@matomezu/base:binder-settings": typeof BINDER_SETTINGS
    "@matomezu/base:binder-settings-opened": typeof BINDER_SETTINGS_OPENED
    "@matomezu/base:binder-duplicate": typeof BINDER_DUPLICATE_COMMAND
    "@matomezu/base:binder-delete": typeof BINDER_DELETE
    "@matomezu/base:page-add-after": typeof PAGE_ADD_AFTER
    "@matomezu/base:page-duplicate": typeof PAGE_DUPLICATE_COMMAND
    "@matomezu/base:page-open-split": typeof PAGE_OPEN_SPLIT
    "@matomezu/base:page-delete": typeof PAGE_DELETE
    "@matomezu/base:page-settings": typeof PAGE_SETTINGS
    "@matomezu/base:page-settings-of": typeof PAGE_SETTINGS_OF
    "@matomezu/base:page-book-settings": typeof PAGE_BOOK_SETTINGS
    "@matomezu/base:book-settings": typeof BOOK_SETTINGS
    "@matomezu/base:print-preview-open": typeof PRINT_PREVIEW_OPEN
    "@matomezu/base:print-preview-of": typeof PRINT_PREVIEW_OF
    "@matomezu/base:print-preview-fit": typeof PRINT_PREVIEW_FIT
    "@matomezu/base:print": typeof PRINT
    "@matomezu/base:settings-set": typeof SETTINGS_SET_COMMAND
    "@matomezu/base:settings-open": typeof SETTINGS_OPEN
    "@matomezu/base:tell-ai": typeof TELL_AI
    "@matomezu/base:note-open": typeof NOTE_OPEN
    "@matomezu/base:note-send": typeof NOTE_SEND
    "@matomezu/base:right-side-panel-close": typeof RIGHT_SIDE_PANEL_CLOSE
    "@matomezu/base:right-side-panel-open": typeof RIGHT_SIDE_PANEL_OPEN
    "@matomezu/base:search-open": typeof SEARCH_OPEN
    "@matomezu/base:search-open-book": typeof SEARCH_OPEN_BOOK
    "@matomezu/base:search-open-replace": typeof SEARCH_OPEN_REPLACE
    "@matomezu/base:search-next": typeof SEARCH_NEXT
    "@matomezu/base:search-previous": typeof SEARCH_PREVIOUS
    "@matomezu/base:search-close": typeof SEARCH_CLOSE
    "@matomezu/base:search-replace-one": typeof SEARCH_REPLACE_ONE
    "@matomezu/base:search-replace-all": typeof SEARCH_REPLACE_ALL
    "@matomezu/base:left-side-panel-close": typeof LEFT_SIDE_PANEL_CLOSE
    "@matomezu/base:wide-search-toggle": typeof WIDE_SEARCH_TOGGLE
  }
  interface LibraryAppearanceTable {
    "@matomezu/base:library": typeof LIBRARY_APPEARANCE
  }
  interface PluginStateTable {
    "@matomezu/base:search": typeof SEARCH_STATE
    "@matomezu/base:last-connector": typeof LAST_CONNECTOR
    "@matomezu/base:note-last-recipient": typeof NOTE_LAST_RECIPIENT
    "@matomezu/base:note-stand": typeof NOTE_STAND
    "@matomezu/base:search-at": typeof SEARCH_AT_STATE
    "@matomezu/base:search-pick": typeof SEARCH_PICK_STATE
    "@matomezu/base:wide-search-mode": typeof WIDE_SEARCH_MODE
    "@matomezu/base:right-side-panel": typeof RIGHT_SIDE_PANEL_STATE
    "@matomezu/base:left-side-panel": typeof LEFT_SIDE_PANEL_STATE
    "@matomezu/base:control-center-maximizers": typeof MAXIMIZERS
    "@matomezu/base:control-center-coverers": typeof COVERERS
    "@matomezu/base:tour-run": typeof TOUR_RUN
    "@matomezu/base:screen-flash": typeof SCREEN_FLASH
    "@matomezu/base:library-folder": typeof LIBRARY_FOLDER
    "@matomezu/base:library-picked": typeof LIBRARY_PICKED
    "@matomezu/base:library-choosing": typeof LIBRARY_CHOOSING
    "@matomezu/base:library-found-picked": typeof LIBRARY_FOUND_PICKED
    "@matomezu/base:unreadable-notice-closed": typeof UNREADABLE_NOTICE_CLOSED
    "@matomezu/base:library-columns": typeof LIBRARY_COLUMNS
    "@matomezu/base:library-unfolded": typeof LIBRARY_UNFOLDED
    "@matomezu/base:library-query": typeof LIBRARY_QUERY
    "@matomezu/base:library-list-kept": typeof LIBRARY_LIST_KEPT
    "@matomezu/base:library-tree-width": typeof LIBRARY_TREE_WIDTH
    "@matomezu/base:library-follow-off": typeof LIBRARY_FOLLOW_OFF
    "@matomezu/base:revealing": typeof REVEALING_STATE
    "@matomezu/base:text-assist": typeof TEXT_ASSIST_STATE
    "@matomezu/base:print-ready": typeof PRINT_READY_STATE
    "@matomezu/base:print-measures": typeof PRINT_MEASURES
    "@matomezu/base:content-hidden": typeof CONTENT_HIDDEN
    "@matomezu/base:wide-stage": typeof WIDE_STAGE
    "@matomezu/base:tool-before-bird": typeof TOOL_BEFORE_BIRD
    "@matomezu/base:print-areas-hidden": typeof PRINT_AREAS_HIDDEN
    "@matomezu/base:minimap-drawn": typeof MINIMAP_DRAWN
    "@matomezu/base:submitted-shown": typeof SUBMITTED_SHOWN
    "@matomezu/base:scroll-surface-seen": typeof SURFACE_SEEN
    "@matomezu/base:scroll-surface-ask": typeof SURFACE_ASK
    "@matomezu/base:scrap-look": typeof SCRAP_LOOK
    "@matomezu/base:places-on-release": typeof PLACES_ON_RELEASE
    "@matomezu/base:mail-bird-visit": typeof MAIL_BIRD_VISIT
    "@matomezu/base:mailbox-picked": typeof MAILBOX_PICKED
    "@matomezu/base:mailbox-reveal": typeof MAILBOX_REVEAL
    "@matomezu/base:mailbox-tab": typeof MAILBOX_TAB
    "@matomezu/base:pressed-anchor": typeof PRESSED_ANCHOR
    "@matomezu/base:held-picker": typeof HELD_PICKER
  }
  interface KeyScopeTable {
    "@matomezu/base:right-side-panel": typeof RIGHT_SIDE_PANEL_KEY_SCOPE // 右サイドパネルの中にフォーカスがある間のキー
    "@matomezu/base:left-side-panel": typeof LEFT_SIDE_PANEL_KEY_SCOPE // 左サイドパネルの中にフォーカスがある間のキー
    "@matomezu/base:search": typeof SEARCH_KEY_SCOPE // 検索ダイアログの入力Formの中のキー
    "@matomezu/base:wide-search-words": typeof WIDE_SEARCH_WORDS_KEY_SCOPE // 横断検索の検索語のテキストFormの中のキー
    "@matomezu/base:note-text": typeof NOTE_TEXT_KEY_SCOPE // 右サイドパネルの伝言のテキストFormの中のキー
    "@matomezu/base:library-tree": typeof LIBRARY_TREE_KEY_SCOPE // 書庫の画面のツリーの中にフォーカスがある間のキー
    "@matomezu/base:library-contents": typeof LIBRARY_CONTENTS_KEY_SCOPE // 書庫の画面の中身の一覧の中にフォーカスがある間のキー
    "@matomezu/base:library-tree-around": typeof LIBRARY_TREE_AROUND_KEY_SCOPE // 書庫の画面のツリーの、行の外にフォーカスがある間のキー（矢印だけ）
    "@matomezu/base:library-contents-around": typeof LIBRARY_CONTENTS_AROUND_KEY_SCOPE // 書庫の画面の中身の一覧の、行の外にフォーカスがある間のキー（矢印だけ）
    "@matomezu/base:library-found": typeof LIBRARY_FOUND_KEY_SCOPE // 書庫の画面の検索の結果の中にフォーカスがある間のキー
    "@matomezu/base:library": typeof LIBRARY_KEY_SCOPE // 書庫の画面の中にフォーカスがある間のキー
    "@matomezu/base:library-screen": typeof LIBRARY_SCREEN_KEY_SCOPE // 書庫のスクリーンの中にフォーカスがある間のキー
    "@matomezu/base:mailbox": typeof MAILBOX_KEY_SCOPE // 郵便箱の画面の中にフォーカスがある間のキー
    "@matomezu/base:tour": typeof TOUR_KEY_SCOPE // ツアーを出している間のキー
  }
  interface DialogTable {
    "@matomezu/base:art-edit": typeof ART_EDIT_DIALOG
    "@matomezu/base:ai-join-guide": typeof AI_JOIN_GUIDE_DIALOG
    "@matomezu/base:join-request": typeof JOIN_REQUEST_DIALOG
    "@matomezu/base:participant-join": typeof PARTICIPANT_JOIN_DIALOG
    "@matomezu/base:participant-welcome": typeof PARTICIPANT_WELCOME_DIALOG
    "@matomezu/base:pending-message": typeof PENDING_MESSAGE_DIALOG
    "@matomezu/base:permission-ask": typeof PERMISSION_ASK_DIALOG
    "@matomezu/base:tool-denied": typeof TOOL_DENIED_DIALOG
    "@matomezu/base:answer-receipt": typeof RECEIPT_DIALOG
    "@matomezu/base:book-new": typeof NEW_BOOK_DIALOG
    "@matomezu/base:library-book-new": typeof LIBRARY_NEW_BOOK_DIALOG
    "@matomezu/base:library-folder-new": typeof LIBRARY_NEW_FOLDER_DIALOG
    "@matomezu/base:library-entry-rename": typeof LIBRARY_RENAME_DIALOG
    "@matomezu/base:library-entry-remove": typeof LIBRARY_REMOVE_DIALOG
    "@matomezu/base:page-new": typeof NEW_PAGE_DIALOG
    "@matomezu/base:page-delete": typeof PAGE_DELETE_DIALOG
    "@matomezu/base:binder-settings": typeof BINDER_SETTINGS_DIALOG
    "@matomezu/base:binder-delete": typeof BINDER_DELETE_DIALOG
    "@matomezu/base:scrap-cut": typeof SCRAP_CUT_DIALOG
    "@matomezu/base:scrap-look": typeof SCRAP_LOOK_DIALOG
    "@matomezu/base:scrap-remove": typeof SCRAP_REMOVE_DIALOG
    "@matomezu/base:outbox-letter-write": typeof OUTBOX_LETTER_WRITE_DIALOG
    "@matomezu/base:image-view": typeof IMAGE_VIEW_DIALOG
    "@matomezu/base:settings-dialog": typeof PAGE_BOOK_SETTINGS_DIALOG
    "@matomezu/base:type-settings-dialog": typeof TYPE_SETTINGS_DIALOG
    "@matomezu/base:settings": typeof SETTINGS_DIALOG
    "@matomezu/base:usage-tours": typeof USAGE_TOURS_DIALOG
  }
}
