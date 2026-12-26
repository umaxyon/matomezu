// タスクボードの文言。フォルダごとの文言の表を 1 つにする
import { joinMessages } from "../base"
import { ARCHIVE_PROGRESS_MESSAGES } from "./archive-progress/messages"
import { BOARD_MESSAGES } from "./board/messages"
import { CLOSED_PROJECTS_MESSAGES } from "./closed-projects/messages"
import { COMPLETION_MESSAGES } from "./completion/messages"
import { CURRENT_TICKET_MESSAGES } from "./current-ticket/messages"
import { CURRENT_WORK_MESSAGES } from "./current-work/messages"
import { PROJECT_MESSAGES } from "./project/messages"
import { PROJECT_CREATE_MESSAGES } from "./project-create/messages"
import { PROJECT_IMPORT_MESSAGES } from "./project-import/messages"
import { PROJECT_LIST_MESSAGES } from "./project-list/messages"
import { PROJECT_SETTINGS_MESSAGES } from "./project-settings/messages"
import { RELEASE_NOTE_MESSAGES } from "./release-notes/messages"
import { STORY_MESSAGES } from "./story/messages"
import { TICKET_MESSAGES } from "./ticket/messages"
import { TICKET_HISTORY_MESSAGES } from "./ticket-history/messages"
import { TICKET_SCREEN_MESSAGES } from "./ticket-screen/messages"
import { TOUR_MESSAGES } from "./tour/messages"
import { TUTORIAL_MESSAGES } from "./tutorial/messages"
import { WIDE_SEARCH_MESSAGES } from "./wide-search/messages"

export const TASKBOARD_MESSAGES = joinMessages(
  COMPLETION_MESSAGES,
  PROJECT_MESSAGES,
  CLOSED_PROJECTS_MESSAGES,
  STORY_MESSAGES,
  TICKET_MESSAGES,
  TICKET_HISTORY_MESSAGES,
  CURRENT_TICKET_MESSAGES,
  CURRENT_WORK_MESSAGES,
  BOARD_MESSAGES,
  PROJECT_LIST_MESSAGES,
  PROJECT_IMPORT_MESSAGES,
  ARCHIVE_PROGRESS_MESSAGES,
  PROJECT_CREATE_MESSAGES,
  PROJECT_SETTINGS_MESSAGES,
  RELEASE_NOTE_MESSAGES,
  TICKET_SCREEN_MESSAGES,
  WIDE_SEARCH_MESSAGES,
  TOUR_MESSAGES,
  TUTORIAL_MESSAGES,
)
