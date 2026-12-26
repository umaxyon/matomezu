// タスクボードのプラグイン: プロジェクト（タスクボード 1 枚）・ストーリー・チケット・チケット履歴・カレントワークの対象の定義と、そのアクションと認可ステップ（閉じたプロジェクトを守る）、プロジェクト設定のダイアログ。
import { defineBuiltin } from "../../plugin-api/builtin"
import {
  CARD_VISIT,
  LANE_SORTS,
  MAXIMIZED,
  PROJECT_BOARD_SHOW,
  PROJECT_ORDER,
  REVEAL_PROJECT,
  SHOWN_BOARD,
  SHOWN_PROJECTS,
  STORY_BOARD_SHOW,
  STORY_MAP_SHOW,
  WORKFLOW_SHOW,
} from "./board"
import { CLOSED_PROJECTS_DIALOG } from "./closed-projects"
import { TICKET_COMPLETE, TICKET_COMPLETED_MAIL } from "./completion"
import {
  CURRENT_WORK,
  FOLLOW_PROJECT_LANES,
  FOLLOW_TICKETS,
  NOTICE_ASSIGNEES,
  TICKET_LEAVE,
  TICKET_START,
  TICKET_SWITCH,
} from "./current-work"
import { kit } from "./kit"
import { PROJECT, PROJECT_ADD, PROJECT_CLOSE, PROJECT_REMOVE, PROJECT_REOPEN, PROJECT_UPDATE } from "./project"
import { PROJECT_CREATE_DIALOG } from "./project-create"
import { LIST_OPEN } from "./project-list"
import { PROJECT_SETTINGS_DIALOG } from "./project-settings"
import {
  FOLLOW_PROJECT_INFO,
  KEPT_RELEASE_NOTE,
  NOTICE_RELEASE_NOTE,
  PROJECT_INFO,
  PROJECT_INFO_FOLDER,
  RELEASE_NOTE_WRITE,
  RELEASE_NOTE_WRITERS,
} from "./release-notes"
import {
  STORY,
  STORY_ADD,
  STORY_CLOSE,
  STORY_LINK,
  STORY_PROMPT,
  STORY_PROMPT_DIALOG,
  STORY_REMOVE,
  STORY_REOPEN,
  STORY_UNLINK,
  STORY_UPDATE,
} from "./story"
import { CLOSED_PROJECT, TICKET, TICKET_ADD, TICKET_LOCK, TICKET_REMOVE, TICKET_UNLOCK, TICKET_UPDATE } from "./ticket"
import { FOLLOW_CLOSE_ASK, HISTORY, TICKET_BODY_UPDATED } from "./ticket-history"
import { SHEET_TO_OPEN, TICKET_SCREEN, TICKET_SCREEN_STATE } from "./ticket-screen"
import {
  type BOARD_LANES_LANDMARK,
  type BOARD_SWITCH_LANDMARK,
  type LANE_MAXIMIZE_LANDMARK,
  type LANE_SORT_LANDMARK,
  type LANE_TITLE_LANDMARK,
  type PROJECT_CHECK_LANDMARK,
  type PROJECT_CREATE_LANDMARK,
  type PROJECT_GRIP_LANDMARK,
  type PROJECT_IMPORT_LANDMARK,
  type PROJECT_LIST_LANDMARK,
  type PROJECT_SETTINGS_LANDMARK,
  type SETTINGS_GENERAL_LANDMARK,
  type SETTINGS_LANES_LANDMARK,
  type SETTINGS_ROWS_LANDMARK,
  type SETTINGS_TAGS_LANDMARK,
  type STORY_BOARD_LANDMARK,
  type STORY_CARD_LANDMARK,
  type STORY_FINISH_LANDMARK,
  type STORY_MAP_LANDMARK,
  type STORY_MAP_SWITCH_LANDMARK,
  STORY_MAP_TOUR,
  type STORY_MAP_ZOOM_LANDMARK,
  type STORY_NEW_LANDMARK,
  type STORY_NUMBER_LANDMARK,
  type STORY_PROGRESS_LANDMARK,
  type STORY_PROMPT_LANDMARK,
  type STORY_SIDE_LANDMARK,
  TASKBOARD_LANDMARKS,
  TASKBOARD_TOUR,
  type TASKBOARD_WHOLE_LANDMARK,
  type TICKET_ADD_LANDMARK,
  type TICKET_ASSIGNEES_LANDMARK,
  type TICKET_BODY_LANDMARK,
  type TICKET_CARD_LANDMARK,
  type TICKET_HISTORY_LANDMARK,
  type TICKET_LOCK_LANDMARK,
  type TICKET_NUMBER_LANDMARK,
  TICKET_NUMBER_PICTURE,
  type TICKET_STEPS_LANDMARK,
  type TICKET_STORY_LANDMARK,
  type TICKET_TAGS_LANDMARK,
  TICKET_TOUR,
  type TICKET_WHOLE_LANDMARK,
  type TICKET_WORK_BOOK_LANDMARK,
  TOUR_PRACTICE_PROJECT_MAKE,
  TOUR_PRACTICE_TICKET_ASSIGN,
  TOUR_PRACTICE_TICKET_MAKE,
  TOUR_PROJECT_MAKE,
  TOUR_SETTINGS,
  TOUR_STORY,
} from "./tour"
import {
  type ANSWER_PICTURE,
  type ASK_PICTURE,
  type ASSIGN_PICTURE,
  type CHECK_PICTURE,
  type END_PICTURE,
  type TUTORIAL,
  TUTORIAL_VALUES,
} from "./tutorial"
import { TICKET_FILTER } from "./wide-search"

export const TASKBOARD_PLUGIN = defineBuiltin(
  kit.plugin({
    subjects: [PROJECT, STORY, TICKET, HISTORY, CURRENT_WORK, KEPT_RELEASE_NOTE],
    actions: [
      PROJECT_ADD,
      PROJECT_UPDATE,
      PROJECT_CLOSE,
      PROJECT_REOPEN,
      PROJECT_REMOVE,
      STORY_ADD,
      STORY_UPDATE,
      STORY_PROMPT,
      STORY_CLOSE,
      STORY_REOPEN,
      STORY_REMOVE,
      STORY_LINK,
      STORY_UNLINK,
      TICKET_ADD,
      TICKET_UPDATE,
      TICKET_REMOVE,
      TICKET_LOCK,
      TICKET_UNLOCK,
      TICKET_BODY_UPDATED,
      TICKET_COMPLETE,
      TICKET_START,
      TICKET_SWITCH,
      TICKET_LEAVE,
      RELEASE_NOTE_WRITE,
      TOUR_PROJECT_MAKE,
      TOUR_PRACTICE_PROJECT_MAKE,
      TOUR_PRACTICE_TICKET_MAKE,
      TOUR_PRACTICE_TICKET_ASSIGN,
    ],
    commands: [PROJECT_BOARD_SHOW, STORY_BOARD_SHOW, STORY_MAP_SHOW, WORKFLOW_SHOW],
    permissions: [CLOSED_PROJECT, RELEASE_NOTE_WRITERS],
    mails: [TICKET_COMPLETED_MAIL],
    followSteps: [
      FOLLOW_TICKETS,
      FOLLOW_PROJECT_LANES,
      NOTICE_ASSIGNEES,
      FOLLOW_PROJECT_INFO,
      NOTICE_RELEASE_NOTE,
      FOLLOW_CLOSE_ASK,
    ],
    backyards: [PROJECT_INFO],
    systemFolders: [PROJECT_INFO_FOLDER],
    dialogs: [PROJECT_SETTINGS_DIALOG, STORY_PROMPT_DIALOG, CLOSED_PROJECTS_DIALOG, PROJECT_CREATE_DIALOG],
    screens: [TICKET_SCREEN],
    userSettings: [PROJECT_ORDER, SHOWN_PROJECTS],
    pluginStates: [
      LIST_OPEN,
      LANE_SORTS,
      MAXIMIZED,
      CARD_VISIT,
      SHOWN_BOARD,
      REVEAL_PROJECT,
      TICKET_SCREEN_STATE,
      SHEET_TO_OPEN,
      TICKET_FILTER,
      TOUR_STORY,
      TOUR_SETTINGS,
    ],
    enumValues: [
      ...TASKBOARD_LANDMARKS,
      TASKBOARD_TOUR,
      STORY_MAP_TOUR,
      TICKET_TOUR,
      TICKET_NUMBER_PICTURE,
      ...TUTORIAL_VALUES,
    ],
  }),
)

declare module "../../core/catalog" {
  interface SubjectTable {
    "@matomezu/taskboard:project": typeof PROJECT
    "@matomezu/taskboard:story": typeof STORY
    "@matomezu/taskboard:ticket": typeof TICKET
    "@matomezu/taskboard:ticket-history": typeof HISTORY
    "@matomezu/taskboard:current-work": typeof CURRENT_WORK
    "@matomezu/taskboard:kept-release-note": typeof KEPT_RELEASE_NOTE
  }
  interface ActionTable {
    "@matomezu/taskboard:project-add": typeof PROJECT_ADD
    "@matomezu/taskboard:tour-project-make": typeof TOUR_PROJECT_MAKE
    "@matomezu/taskboard:tour-practice-project-make": typeof TOUR_PRACTICE_PROJECT_MAKE
    "@matomezu/taskboard:tour-practice-ticket-assign": typeof TOUR_PRACTICE_TICKET_ASSIGN
    "@matomezu/taskboard:tour-practice-ticket-make": typeof TOUR_PRACTICE_TICKET_MAKE
    "@matomezu/taskboard:project-update": typeof PROJECT_UPDATE
    "@matomezu/taskboard:project-close": typeof PROJECT_CLOSE
    "@matomezu/taskboard:project-reopen": typeof PROJECT_REOPEN
    "@matomezu/taskboard:project-remove": typeof PROJECT_REMOVE
    "@matomezu/taskboard:story-add": typeof STORY_ADD
    "@matomezu/taskboard:story-update": typeof STORY_UPDATE
    "@matomezu/taskboard:story-prompt-write": typeof STORY_PROMPT
    "@matomezu/taskboard:story-close": typeof STORY_CLOSE
    "@matomezu/taskboard:story-reopen": typeof STORY_REOPEN
    "@matomezu/taskboard:story-remove": typeof STORY_REMOVE
    "@matomezu/taskboard:story-link": typeof STORY_LINK
    "@matomezu/taskboard:story-unlink": typeof STORY_UNLINK
    "@matomezu/taskboard:ticket-add": typeof TICKET_ADD
    "@matomezu/taskboard:ticket-update": typeof TICKET_UPDATE
    "@matomezu/taskboard:ticket-remove": typeof TICKET_REMOVE
    "@matomezu/taskboard:ticket-lock": typeof TICKET_LOCK
    "@matomezu/taskboard:ticket-unlock": typeof TICKET_UNLOCK
    "@matomezu/taskboard:ticket-body-updated": typeof TICKET_BODY_UPDATED
    "@matomezu/taskboard:ticket-complete": typeof TICKET_COMPLETE
    "@matomezu/taskboard:ticket-start": typeof TICKET_START
    "@matomezu/taskboard:ticket-switch": typeof TICKET_SWITCH
    "@matomezu/taskboard:ticket-leave": typeof TICKET_LEAVE
    "@matomezu/taskboard:release-note-write": typeof RELEASE_NOTE_WRITE
  }
  interface CommandTable {
    "@matomezu/taskboard:project-board-show": typeof PROJECT_BOARD_SHOW
    "@matomezu/taskboard:story-board-show": typeof STORY_BOARD_SHOW
    "@matomezu/taskboard:workflow-show": typeof WORKFLOW_SHOW
    "@matomezu/taskboard:story-map-show": typeof STORY_MAP_SHOW
  }
  interface UserSettingTable {
    "@matomezu/taskboard:project-order": typeof PROJECT_ORDER
    "@matomezu/taskboard:shown-projects": typeof SHOWN_PROJECTS
  }
  interface PluginStateTable {
    "@matomezu/taskboard:reveal-project": typeof REVEAL_PROJECT
    "@matomezu/taskboard:list-open": typeof LIST_OPEN
    "@matomezu/taskboard:lane-sorts": typeof LANE_SORTS
    "@matomezu/taskboard:maximized": typeof MAXIMIZED
    "@matomezu/taskboard:card-visit": typeof CARD_VISIT
    "@matomezu/taskboard:shown-board": typeof SHOWN_BOARD
    "@matomezu/taskboard:tour-story": typeof TOUR_STORY
    "@matomezu/taskboard:tour-settings": typeof TOUR_SETTINGS
    "@matomezu/taskboard:ticket-screen-state": typeof TICKET_SCREEN_STATE
    "@matomezu/taskboard:ticket-sheet-to-open": typeof SHEET_TO_OPEN
    "@matomezu/taskboard:ticket-filter": typeof TICKET_FILTER
  }
  interface ScreenTable {
    "@matomezu/taskboard:ticket-screen": typeof TICKET_SCREEN
  }
  interface MailTable {
    "@matomezu/taskboard:ticket-completed-mail": typeof TICKET_COMPLETED_MAIL
  }
  interface PermissionTable {
    "@matomezu/taskboard:closed-project": typeof CLOSED_PROJECT
    "@matomezu/taskboard:release-note-writers": typeof RELEASE_NOTE_WRITERS
  }
  interface SystemFolderTable {
    "@matomezu/taskboard:project-info": typeof PROJECT_INFO_FOLDER
  }
  interface BackyardTable {
    "@matomezu/taskboard:project-info": typeof PROJECT_INFO
  }
  interface DialogTable {
    "@matomezu/taskboard:project-settings": typeof PROJECT_SETTINGS_DIALOG
    "@matomezu/taskboard:story-prompt": typeof STORY_PROMPT_DIALOG
    "@matomezu/taskboard:closed-projects": typeof CLOSED_PROJECTS_DIALOG
    "@matomezu/taskboard:project-create": typeof PROJECT_CREATE_DIALOG
  }
  interface EnumValueTable {
    "@matomezu/taskboard:taskboard-whole": typeof TASKBOARD_WHOLE_LANDMARK
    "@matomezu/taskboard:project-list": typeof PROJECT_LIST_LANDMARK
    "@matomezu/taskboard:board-switch": typeof BOARD_SWITCH_LANDMARK
    "@matomezu/taskboard:project-check": typeof PROJECT_CHECK_LANDMARK
    "@matomezu/taskboard:project-grip": typeof PROJECT_GRIP_LANDMARK
    "@matomezu/taskboard:project-create": typeof PROJECT_CREATE_LANDMARK
    "@matomezu/taskboard:project-import": typeof PROJECT_IMPORT_LANDMARK
    "@matomezu/taskboard:project-settings": typeof PROJECT_SETTINGS_LANDMARK
    "@matomezu/taskboard:settings-general": typeof SETTINGS_GENERAL_LANDMARK
    "@matomezu/taskboard:settings-lanes": typeof SETTINGS_LANES_LANDMARK
    "@matomezu/taskboard:settings-plugin-rows": typeof SETTINGS_ROWS_LANDMARK
    "@matomezu/taskboard:settings-tags": typeof SETTINGS_TAGS_LANDMARK
    "@matomezu/taskboard:ticket-add": typeof TICKET_ADD_LANDMARK
    "@matomezu/taskboard:lane-title": typeof LANE_TITLE_LANDMARK
    "@matomezu/taskboard:lane-sort": typeof LANE_SORT_LANDMARK
    "@matomezu/taskboard:lane-maximize": typeof LANE_MAXIMIZE_LANDMARK
    "@matomezu/taskboard:ticket-card": typeof TICKET_CARD_LANDMARK
    "@matomezu/taskboard:board-lanes": typeof BOARD_LANES_LANDMARK
    "@matomezu/taskboard:story-map": typeof STORY_MAP_LANDMARK
    "@matomezu/taskboard:story-map-switch": typeof STORY_MAP_SWITCH_LANDMARK
    "@matomezu/taskboard:story-card": typeof STORY_CARD_LANDMARK
    "@matomezu/taskboard:story-side": typeof STORY_SIDE_LANDMARK
    "@matomezu/taskboard:story-number": typeof STORY_NUMBER_LANDMARK
    "@matomezu/taskboard:story-prompt": typeof STORY_PROMPT_LANDMARK
    "@matomezu/taskboard:story-board": typeof STORY_BOARD_LANDMARK
    "@matomezu/taskboard:story-progress": typeof STORY_PROGRESS_LANDMARK
    "@matomezu/taskboard:story-finish": typeof STORY_FINISH_LANDMARK
    "@matomezu/taskboard:story-new": typeof STORY_NEW_LANDMARK
    "@matomezu/taskboard:story-map-zoom": typeof STORY_MAP_ZOOM_LANDMARK
    "@matomezu/taskboard:taskboard-tour": typeof TASKBOARD_TOUR
    "@matomezu/taskboard:story-map-tour": typeof STORY_MAP_TOUR
    "@matomezu/taskboard:ticket-whole": typeof TICKET_WHOLE_LANDMARK
    "@matomezu/taskboard:ticket-number": typeof TICKET_NUMBER_LANDMARK
    "@matomezu/taskboard:ticket-work-book": typeof TICKET_WORK_BOOK_LANDMARK
    "@matomezu/taskboard:ticket-number-picture": typeof TICKET_NUMBER_PICTURE
    "@matomezu/taskboard:ticket-assignees": typeof TICKET_ASSIGNEES_LANDMARK
    "@matomezu/taskboard:ticket-steps": typeof TICKET_STEPS_LANDMARK
    "@matomezu/taskboard:ticket-tags": typeof TICKET_TAGS_LANDMARK
    "@matomezu/taskboard:ticket-story": typeof TICKET_STORY_LANDMARK
    "@matomezu/taskboard:ticket-body": typeof TICKET_BODY_LANDMARK
    "@matomezu/taskboard:ticket-history": typeof TICKET_HISTORY_LANDMARK
    "@matomezu/taskboard:ticket-lock": typeof TICKET_LOCK_LANDMARK
    "@matomezu/taskboard:ticket-tour": typeof TICKET_TOUR
    "@matomezu/taskboard:tutorial": typeof TUTORIAL
    "@matomezu/taskboard:tutorial-ask-picture": typeof ASK_PICTURE
    "@matomezu/taskboard:tutorial-assign-picture": typeof ASSIGN_PICTURE
    "@matomezu/taskboard:tutorial-answer-picture": typeof ANSWER_PICTURE
    "@matomezu/taskboard:tutorial-check-picture": typeof CHECK_PICTURE
    "@matomezu/taskboard:tutorial-end-picture": typeof END_PICTURE
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
