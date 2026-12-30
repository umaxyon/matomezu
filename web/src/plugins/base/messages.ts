// base の文言（各フォルダの文言を集めたもの）
import { ANSWER_SHEET_MESSAGES } from "./answer-sheet/messages"
import { ARRANGED_MESSAGES } from "./arranged/messages"
import { ART_MESSAGES } from "./art/messages"
import { ASSETS_MESSAGES } from "./assets/messages"
import { BACKUP_MESSAGES } from "./backup/messages"
import { BIRDS_MESSAGES } from "./birds/messages"
import { BOOK_LOOK_MESSAGES } from "./book-look/messages"
import { BOOK_NEW_MESSAGES } from "./book-new/messages"
import { BOOK_SETTINGS_MESSAGES } from "./book-settings/messages"
import { BOOKMARK_MESSAGES } from "./bookmarks/messages"
import { BUSY_MESSAGES } from "./busy-host/messages"
import { CLIP_PASTE_MESSAGES } from "./clip-paste/messages"
import { CLOSE_REQUEST_MESSAGES } from "./close-request/messages"
import { CONSULT_THREAD_MESSAGES } from "./consult-thread/messages"
import { MENU_MESSAGES } from "./context-menu/messages"
import { CORNER_MESSAGES } from "./corner-status/messages"
import { DEVELOPER_LOG_MESSAGES } from "./developer-log/messages"
import { DIALOG_MESSAGES } from "./dialog-host/messages"
import { EXAMPLES_MESSAGES } from "./examples/messages"
import { HISTORY_MESSAGES } from "./history/messages"
import { IMAGE_ATTACH_MESSAGES } from "./image-attach/messages"
import { ITEM_PARTS_MESSAGES } from "./item-parts/messages"
import { LANDMARK_MESSAGES } from "./landmark/messages"
import { LEFT_SIDE_PANEL_MESSAGES } from "./left-side-panel/messages"
import { LIBRARY_MESSAGES } from "./library/messages"
import { LOCK_MESSAGES } from "./lock/messages"
import { LOOKS_MESSAGES } from "./looks/messages"
import { MAIL_MESSAGES } from "./mail/messages"
import { MARK_MESSAGES } from "./mark/messages"
import { MARKDOWN_DOCUMENT_MESSAGES } from "./markdown/messages"
import { MINIMAP_MESSAGES } from "./minimap/messages"
import { NOTE_MESSAGES } from "./note/messages"
import { OFFLINE_MESSAGES } from "./offline/messages"
import { OPEN_GUIDE_MESSAGES } from "./open-guide/messages"
import { PAGE_TABS_MESSAGES } from "./page-tabs/messages"
import { PAGE_MESSAGES } from "./pages/messages"
import { PARTICIPANT_MESSAGES } from "./participant/messages"
import { PRINT_PREVIEW_MESSAGES } from "./print-preview/messages"
import { RECORD_OPEN_MESSAGES } from "./record-open/messages"
import { RIGHT_SIDE_PANEL_MESSAGES } from "./right-side-panel/messages"
import { SCRAP_MESSAGES } from "./scrap/messages"
import { SCREEN_RECORD_MESSAGES } from "./screen-record/messages"
import { SEARCH_MESSAGES } from "./search/messages"
import { SERVICE_ICON_MESSAGES } from "./service-icon/messages"
import { SETTINGS_MESSAGES } from "./settings/messages"
import { STAGE_MESSAGES } from "./stage/messages"
import { ASK_MESSAGES } from "./stand/messages"
import { STARTUP_ERROR_MESSAGES } from "./startup-error/messages"
import { STOPPED_MARK_MESSAGES } from "./stopped-mark/messages"
import { TEXT_MESSAGES } from "./text/messages"
import { TOOL_PICKER_MESSAGES } from "./tool-picker/messages"
import { TOOL_SWITCH_MESSAGES } from "./tool-switch/messages"
import { TOOLBOX_MESSAGES } from "./toolbox/messages"
import { TOUR_RUN_MESSAGES } from "./tour-run/messages"
import { UPDATE_MESSAGES } from "./update/messages"
import { USAGE_TOUR_MESSAGES } from "./usage-tour/messages"
import { joinMessages } from "./utils/join-messages"
import { UTILS_MESSAGES } from "./utils/messages"
import { VISITOR_MESSAGES } from "./visitor/messages"
import { WAIT_NUDGE_MESSAGES } from "./wait-nudge/messages"
import { WIDE_SEARCH_MESSAGES } from "./wide-search/messages"
import { WINDOW_MESSAGES } from "./window/messages"
import { WINDOW_IO_MESSAGES } from "./window-io/messages"
import { ZOOM_MESSAGES } from "./zoom/messages"

export const BASE_MESSAGES = joinMessages(
  STAGE_MESSAGES,
  VISITOR_MESSAGES,
  WINDOW_MESSAGES,
  TOOL_SWITCH_MESSAGES,
  TOOL_PICKER_MESSAGES,
  MINIMAP_MESSAGES,
  ZOOM_MESSAGES,
  LANDMARK_MESSAGES,
  TOUR_RUN_MESSAGES,
  USAGE_TOUR_MESSAGES,
  SEARCH_MESSAGES,
  TOOLBOX_MESSAGES,
  DIALOG_MESSAGES,
  MENU_MESSAGES,
  BOOK_LOOK_MESSAGES,
  BOOK_SETTINGS_MESSAGES,
  ASSETS_MESSAGES,
  BOOK_NEW_MESSAGES,
  LIBRARY_MESSAGES,
  PAGE_MESSAGES,
  PAGE_TABS_MESSAGES,
  LOCK_MESSAGES,
  PRINT_PREVIEW_MESSAGES,
  NOTE_MESSAGES,
  MARK_MESSAGES,
  RIGHT_SIDE_PANEL_MESSAGES,
  LEFT_SIDE_PANEL_MESSAGES,
  IMAGE_ATTACH_MESSAGES,
  CONSULT_THREAD_MESSAGES,
  MAIL_MESSAGES,
  ANSWER_SHEET_MESSAGES,
  BUSY_MESSAGES,
  CLIP_PASTE_MESSAGES,
  CLOSE_REQUEST_MESSAGES,
  SCREEN_RECORD_MESSAGES,
  BOOKMARK_MESSAGES,
  SCRAP_MESSAGES,
  EXAMPLES_MESSAGES,
  WIDE_SEARCH_MESSAGES,
  RECORD_OPEN_MESSAGES,
  PARTICIPANT_MESSAGES,
  BIRDS_MESSAGES,
  MARKDOWN_DOCUMENT_MESSAGES,
  SETTINGS_MESSAGES,
  LOOKS_MESSAGES,
  ITEM_PARTS_MESSAGES,
  ART_MESSAGES,
  SERVICE_ICON_MESSAGES,
  TEXT_MESSAGES,
  UTILS_MESSAGES,
  CORNER_MESSAGES,
  ARRANGED_MESSAGES,
  ASK_MESSAGES,
  HISTORY_MESSAGES,
  OPEN_GUIDE_MESSAGES,
  STARTUP_ERROR_MESSAGES,
  STOPPED_MARK_MESSAGES,
  UPDATE_MESSAGES,
  DEVELOPER_LOG_MESSAGES,
  BACKUP_MESSAGES,
  OFFLINE_MESSAGES,
  WINDOW_IO_MESSAGES,
  WAIT_NUDGE_MESSAGES,
)
