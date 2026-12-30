// タスクボードのプラグインの見た目: コントロールセンターの左の列のプロジェクトの一覧、プロジェクトの画面のタスクボード、ワークルームの枠の列、参加者の行の 1 行、プロジェクト設定とストーリーとプロジェクトを作るダイアログ、
// 参加を受け入れたときのダイアログのプロジェクト作成ステッパーと、その段「管理者」

import { definePluginUi } from "../../plugin-api/ui"
import { TASKBOARD_PLUGIN } from "."
import { TASKBOARD } from "./board/ui"
import { CLOSED_PROJECTS_DIALOG } from "./closed-projects"
import { CLOSED_PROJECTS_BUTTON, ClosedProjectsDialog } from "./closed-projects/ui"
import { WORKROOM_CURRENT_LINE, WORKROOM_TASK_COLUMNS } from "./current-ticket/ui"
import { kit } from "./kit"
import { MENU_ROW_ICONS } from "./menu-icons"
import {
  type FirstProjectStepProps,
  NEW_PROJECT_STEPS,
  PROJECT_CREATE_DIALOG,
  type ProjectStepProps,
} from "./project-create"
import { FIRST_PROJECT_ADMIN_STEP, FIRST_PROJECT_WELCOME, ProjectCreateDialog } from "./project-create/ui"
import { PROJECT_LIST } from "./project-list/ui"
import { PROJECT_SETTINGS_DIALOG, PROJECT_SETTINGS_GENERAL } from "./project-settings"
import { ProjectSettingsDialog } from "./project-settings/ui"
import { PROJECT_INFO_FOLDER } from "./release-notes"
import { PROJECT_INFO_ICON, RELEASE_NOTES_BUTTON } from "./release-notes/ui"
import { STORY_PROMPT_DIALOG } from "./story"
import { StoryPromptDialog } from "./story/ui"
import { TICKET_QUESTION_OPENER, TICKET_SCREEN_VIEW } from "./ticket-screen/ui"
import { TICKET_NUMBER_PICTURES } from "./tour/ui"
import { TUTORIAL_PICTURES } from "./tutorial/ui"
import { HISTORY_OPENER, TICKET_MODE, TICKET_OPENER } from "./wide-search/ui"

export const TASKBOARD_UI = definePluginUi(TASKBOARD_PLUGIN, {
  systemFolderIcons: { [PROJECT_INFO_FOLDER.id]: PROJECT_INFO_ICON },
  widgets: [
    PROJECT_LIST,
    TASKBOARD,
    RELEASE_NOTES_BUTTON,
    WORKROOM_TASK_COLUMNS,
    WORKROOM_CURRENT_LINE,
    TICKET_SCREEN_VIEW,
    TICKET_MODE,
    TICKET_OPENER,
    HISTORY_OPENER,
    TICKET_QUESTION_OPENER,
    CLOSED_PROJECTS_BUTTON,
    FIRST_PROJECT_WELCOME,
    FIRST_PROJECT_ADMIN_STEP,
  ],
  dialogViews: {
    [PROJECT_SETTINGS_DIALOG.id]: ProjectSettingsDialog,
    [STORY_PROMPT_DIALOG.id]: StoryPromptDialog,
    [CLOSED_PROJECTS_DIALOG.id]: ClosedProjectsDialog,
    [PROJECT_CREATE_DIALOG.id]: ProjectCreateDialog,
  },
  enumValueIcons: { ...TUTORIAL_PICTURES, ...TICKET_NUMBER_PICTURES },
  dialogSlots: {
    [PROJECT_SETTINGS_DIALOG.id]: [PROJECT_SETTINGS_GENERAL],
    [PROJECT_CREATE_DIALOG.id]: [NEW_PROJECT_STEPS],
  },
  commandIcons: {
    [kit.name("project-board-show")]: MENU_ROW_ICONS.board,
    [kit.name("story-board-show")]: MENU_ROW_ICONS.board,
    [kit.name("story-map-show")]: MENU_ROW_ICONS.map,
  },
})

declare module "../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/taskboard:ticket-context": { ticket: string } // タスクボードのチケットカード（右クリックしたチケットの id）
  }
  interface SlotTable {
    "@matomezu/taskboard:plugin-frames": { project: string; top: boolean } // プロジェクトのレーンの右に並べる、プラグインフレーム（そのボードのプロジェクトの id と、プロジェクトの画面の一番上のボードかを受け取る）
    "@matomezu/taskboard:lane-frames": { project: string; lane: string; top: boolean } // レーンのチケットカードの並びの先頭に置く、プラグインフレーム（そのボードのプロジェクトとレーンの id と、プロジェクトの画面の一番上のボードかを受け取る）
    "@matomezu/taskboard:workflow-view": {
      project: string
      registerLeave: (leave: (go: () => void) => void) => () => void
      onSaving: (saving: boolean) => void // 保存の答えを待つ間は true。ボードの切り替えを押せなくする
    }
    "@matomezu/taskboard:story-map-footer": { project: string } // ストーリーの地図の帯の、［＋ ストーリー］の右に並べるボタン（そのストーリーの地図のプロジェクトの id を受け取る）
    "@matomezu/taskboard:project-settings-general": { project: string } // プロジェクトの設定の全般のタブの末尾の行（直すプロジェクトの id を受け取る）
    "@matomezu/taskboard:first-project-steps": FirstProjectStepProps // 参加を受け入れたときのダイアログの、プロジェクト作成ステッパーの段（作ったプロジェクト・受け入れた参加者の id と、次の段へ進む next を受け取る）
    "@matomezu/taskboard:new-project-steps": ProjectStepProps // プロジェクトを作るダイアログの、プロジェクト作成ステッパーの段（作ったプロジェクトの id と、次の段へ進む next を受け取る）
  }
  interface WidgetTable {
    "@matomezu/taskboard:project-list": typeof PROJECT_LIST
    "@matomezu/taskboard:taskboard": typeof TASKBOARD
    "@matomezu/taskboard:release-notes-button": typeof RELEASE_NOTES_BUTTON
    "@matomezu/taskboard:workroom-columns": typeof WORKROOM_TASK_COLUMNS
    "@matomezu/taskboard:workroom-current-line": typeof WORKROOM_CURRENT_LINE
    "@matomezu/taskboard:ticket-screen-view": typeof TICKET_SCREEN_VIEW
    "@matomezu/taskboard:wide-search-ticket": typeof TICKET_MODE
    "@matomezu/taskboard:wide-search-open-ticket": typeof TICKET_OPENER
    "@matomezu/taskboard:ticket-question-opener": typeof TICKET_QUESTION_OPENER
    "@matomezu/taskboard:wide-search-open-history": typeof HISTORY_OPENER
    "@matomezu/taskboard:closed-projects-button": typeof CLOSED_PROJECTS_BUTTON
    "@matomezu/taskboard:first-project-welcome": typeof FIRST_PROJECT_WELCOME
    "@matomezu/taskboard:first-project-admin-step": typeof FIRST_PROJECT_ADMIN_STEP
  }
}
