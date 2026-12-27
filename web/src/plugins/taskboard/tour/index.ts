// タスクボードの使い方のツアー「タスクボード」「ストーリーマップ」「チケット」と、「タスクボード」のスポットが指すランドマーク（タスクボードが描く物に付ける名前。「ストーリーマップ」の物は map-landmarks.ts、プロジェクト設定の物は settings-landmarks.ts、「チケット」の物は ticket-landmarks.ts）。
// スポットは、コントロールセンターのプロジェクトの画面（コントロールセンターがスクリーンの定義の viewsInside に名乗る画面）を窓に出して見せる。
// 一覧を開く・ボードを替える・ストーリーを選ぶのは、ランドマークの準備（tour-refs.tsx。プロジェクト設定を開くのは settings-refs.tsx）
import { kit } from "../kit"
import { TOUR_PROJECT_MAKE, TOUR_SETTINGS, TOUR_STORY } from "./data"
import {
  STORY_BOARD_LANDMARK,
  STORY_CARD_LANDMARK,
  STORY_FINISH_LANDMARK,
  STORY_MAP_LANDMARKS,
  STORY_MAP_SWITCH_LANDMARK,
  STORY_MAP_ZOOM_LANDMARK,
  STORY_NEW_LANDMARK,
  STORY_NUMBER_LANDMARK,
  STORY_PROGRESS_LANDMARK,
  STORY_PROMPT_LANDMARK,
  STORY_SIDE_LANDMARK,
} from "./map-landmarks"
import {
  SETTINGS_GENERAL_LANDMARK,
  SETTINGS_LANDMARKS,
  SETTINGS_LANES_LANDMARK,
  SETTINGS_ROWS_LANDMARK,
  SETTINGS_TAGS_LANDMARK,
} from "./settings-landmarks"
import {
  TICKET_ASSIGNEES_LANDMARK,
  TICKET_BODY_LANDMARK,
  TICKET_HISTORY_LANDMARK,
  TICKET_LANDMARKS,
  TICKET_LOCK_LANDMARK,
  TICKET_NUMBER_LANDMARK,
  TICKET_STEPS_LANDMARK,
  TICKET_STORY_LANDMARK,
  TICKET_TAGS_LANDMARK,
  TICKET_WHOLE_LANDMARK,
  TICKET_WORK_BOOK_LANDMARK,
} from "./ticket-landmarks"

// ほかのプラグインの定義は id で名指す: base の列挙と、コントロールセンターがスクリーンの定義の viewsInside に名乗るプロジェクトの画面
// （定義の表に無くても読めるよう、型を付けない）
const LANDMARK = "@matomezu/base:landmark"
const USAGE_TOUR = "@matomezu/base:usage-tour"
const PROJECTS_VIEW = "@matomezu/control-center:projects-area"

// プロジェクトの画面のタスクボードの全体（プロジェクトが無ければ、その文と作るボタン）
export const TASKBOARD_WHOLE_LANDMARK = kit.defineEnumValue({
  id: "taskboard-whole",
  enum: LANDMARK,
  title: "Projects screen",
  aiDescription: "The task boards of the projects screen in the control center, one for each shown project.",
  data: {},
})

// コントロールセンターの左の列のプロジェクトの一覧。指すと、一覧を開く
export const PROJECT_LIST_LANDMARK = kit.defineEnumValue({
  id: "project-list",
  enum: LANDMARK,
  title: "Project list",
  aiDescription:
    "The project list in the left column of the control center: it chooses the projects shown, and creates and imports projects. Pointing at it opens the list.",
  data: {},
})

// 最初に出ているタスクボードの、ボードの切り替え
export const BOARD_SWITCH_LANDMARK = kit.defineEnumValue({
  id: "board-switch",
  enum: LANDMARK,
  title: "Board switch",
  aiDescription:
    "The switch in the title band of the first shown task board, between the story map and the project board.",
  data: {},
})

// 最初に出ているタスクボードのレーンの並び。指すと、そのタスクボードにプロジェクトボードを出す
export const BOARD_LANES_LANDMARK = kit.defineEnumValue({
  id: "board-lanes",
  enum: LANDMARK,
  title: "Lanes",
  aiDescription:
    "The lanes of the first shown task board, with the ticket cards in them. Pointing at them shows the project board on that task board.",
  data: {},
})

// 最初に出ているタスクボードのストーリーの地図。指すと、そのタスクボードにストーリーの地図を出す
export const STORY_MAP_LANDMARK = kit.defineEnumValue({
  id: "story-map",
  enum: LANDMARK,
  title: "Story map",
  aiDescription: "The story map of the first shown task board. Pointing at it shows the story map on that task board.",
  data: {},
})

// プロジェクトの一覧の物（指すと、一覧を開く）・題の帯のボタン・最初のレーンの物（指すと、プロジェクトボードを出す）
export const PROJECT_CHECK_LANDMARK = kit.defineEnumValue({
  id: "project-check",
  enum: LANDMARK,
  title: "Show a project",
  aiDescription:
    "The check box of the tour's project in the project list: it shows or hides its task board. Pointing at it opens the list. It is there only during the usage tour that makes that project.",
  data: {},
})

export const PROJECT_GRIP_LANDMARK = kit.defineEnumValue({
  id: "project-grip",
  enum: LANDMARK,
  title: "Project grip",
  aiDescription:
    "The grip of the tour's project in the project list: dragging it changes the order of the projects. Pointing at it opens the list. It is there only during the usage tour that makes that project.",
  data: {},
})

export const PROJECT_CREATE_LANDMARK = kit.defineEnumValue({
  id: "project-create",
  enum: LANDMARK,
  title: "Make a project button",
  aiDescription: "The + button of the project list, which makes a project.",
  data: {},
})

export const PROJECT_IMPORT_LANDMARK = kit.defineEnumValue({
  id: "project-import",
  enum: LANDMARK,
  title: "Import a project button",
  aiDescription: "The button of the project list that imports a project from a file.",
  data: {},
})

export const PROJECT_SETTINGS_LANDMARK = kit.defineEnumValue({
  id: "project-settings",
  enum: LANDMARK,
  title: "Project settings button",
  aiDescription:
    "The gear in the title band of the tour's task board, which opens the project's settings (lanes, tags and how cards look). It is there only during the usage tour that makes that project.",
  data: {},
})

export const TICKET_ADD_LANDMARK = kit.defineEnumValue({
  id: "ticket-add",
  enum: LANDMARK,
  title: "Add ticket button",
  aiDescription:
    "The + ticket button in the title band of the tour's task board, which asks an AI to make a ticket. It is there only during the usage tour that makes that project.",
  data: {},
})

export const LANE_TITLE_LANDMARK = kit.defineEnumValue({
  id: "lane-title",
  enum: LANDMARK,
  title: "Lane title",
  aiDescription:
    "The title of the first lane of the tour's task board, with how many tickets it has. Pointing at it shows the project board. It is there only during the usage tour that makes that project.",
  data: {},
})

export const LANE_SORT_LANDMARK = kit.defineEnumValue({
  id: "lane-sort",
  enum: LANDMARK,
  title: "Sort button of a lane",
  aiDescription:
    "The button that sorts the cards of the first lane of the tour's task board. Pointing at it shows the project board, with the button that maximizes the lane. It is there only during the usage tour that makes that project.",
  data: {},
})

export const LANE_MAXIMIZE_LANDMARK = kit.defineEnumValue({
  id: "lane-maximize",
  enum: LANDMARK,
  title: "Maximize button of a lane",
  aiDescription:
    "The button that maximizes the first lane of the tour's task board. Pointing at it shows the project board. It is there only during the usage tour that makes that project.",
  data: {},
})

export const TICKET_CARD_LANDMARK = kit.defineEnumValue({
  id: "ticket-card",
  enum: LANDMARK,
  title: "Ticket card",
  aiDescription:
    "The first ticket card in the first lane of the tour's task board. Pointing at it shows the project board. It is there only during the usage tour that makes that project.",
  data: {},
})

const view = PROJECTS_VIEW

export const TASKBOARD_TOUR = kit.defineEnumValue({
  id: "taskboard-tour",
  enum: USAGE_TOUR,
  title: "Task board",
  aiDescription:
    "A usage tour of the task board, on a project made for the tour: the project list and its buttons, the title band of a task board, the lanes and the ticket cards.",
  data: {
    order: 40,
    tourData: [TOUR_PROJECT_MAKE.id],
    spots: [
      { text: kit.message("Taskboard tour: projects"), landmark: TASKBOARD_WHOLE_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: list"), landmark: PROJECT_LIST_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: check"), landmark: PROJECT_CHECK_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: grip"), landmark: PROJECT_GRIP_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: create"), landmark: PROJECT_CREATE_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: import"), landmark: PROJECT_IMPORT_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: settings"), landmark: PROJECT_SETTINGS_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: settings general"), landmark: SETTINGS_GENERAL_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: settings glossary"), landmark: SETTINGS_ROWS_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: settings tags"), landmark: SETTINGS_TAGS_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: settings lanes"), landmark: SETTINGS_LANES_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: add ticket"), landmark: TICKET_ADD_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: switch"), landmark: BOARD_SWITCH_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: lane"), landmark: LANE_TITLE_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: lane tools"), landmark: LANE_SORT_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: card"), landmark: TICKET_CARD_LANDMARK.id, view },
    ],
  },
})

export const STORY_MAP_TOUR = kit.defineEnumValue({
  id: "story-map-tour",
  enum: USAGE_TOUR,
  title: "Story map tour",
  aiDescription:
    "A usage tour of the story map, on a project made for the tour: adding a story, the story cards and arrows, the panel of a story (its number, prompt, progress, finishing, and its board), and the zoom.",
  data: {
    order: 60,
    tourData: [TOUR_PROJECT_MAKE.id],
    spots: [
      { text: kit.message("Story map tour: switch"), landmark: STORY_MAP_SWITCH_LANDMARK.id, view },
      { text: kit.message("Story map tour: add"), landmark: STORY_NEW_LANDMARK.id, view },
      { text: kit.message("Story map tour: card"), landmark: STORY_CARD_LANDMARK.id, view },
      { text: kit.message("Story map tour: side"), landmark: STORY_SIDE_LANDMARK.id, view },
      { text: kit.message("Story map tour: number"), landmark: STORY_NUMBER_LANDMARK.id, view },
      { text: kit.message("Story map tour: prompt"), landmark: STORY_PROMPT_LANDMARK.id, view },
      { text: kit.message("Story map tour: progress"), landmark: STORY_PROGRESS_LANDMARK.id, view },
      { text: kit.message("Story map tour: finish"), landmark: STORY_FINISH_LANDMARK.id, view },
      { text: kit.message("Story map tour: board"), landmark: STORY_BOARD_LANDMARK.id, view },
      { text: kit.message("Story map tour: zoom"), landmark: STORY_MAP_ZOOM_LANDMARK.id, view },
    ],
  },
})

// チケット番号の絵（描くのは TicketNumberPicture.tsx）
export const TICKET_NUMBER_PICTURE = kit.defineEnumValue({
  id: "ticket-number-picture",
  enum: "@matomezu/base:tour-picture",
  title: "Ticket number picture",
  aiDescription: "A picture that tells the parts of a ticket number: the story, the prefix and the number.",
  data: {},
})

// ツアー用のチケットのスクリーンを開いてから見せる
const onTicket = { madeScreen: TOUR_PROJECT_MAKE.id }

export const TICKET_TOUR = kit.defineEnumValue({
  id: "ticket-tour",
  enum: USAGE_TOUR,
  title: "Ticket tour",
  aiDescription:
    "A usage tour of the ticket screen, on a ticket made for the tour: the number, the assignees, the priority and volume, the tags, the story, the body, the history, the work book, and locking and deleting.",
  data: {
    order: 50,
    tourData: [TOUR_PROJECT_MAKE.id],
    spots: [
      { text: kit.message("Ticket tour: whole"), landmark: TICKET_WHOLE_LANDMARK.id, ...onTicket },
      {
        text: kit.message("Ticket tour: number"),
        landmark: TICKET_NUMBER_LANDMARK.id,
        picture: TICKET_NUMBER_PICTURE.id,
        pictureBelow: true,
        ...onTicket,
      },
      { text: kit.message("Ticket tour: assignees"), landmark: TICKET_ASSIGNEES_LANDMARK.id, ...onTicket },
      { text: kit.message("Ticket tour: steps"), landmark: TICKET_STEPS_LANDMARK.id, ...onTicket },
      { text: kit.message("Ticket tour: tags"), landmark: TICKET_TAGS_LANDMARK.id, ...onTicket },
      { text: kit.message("Ticket tour: story"), landmark: TICKET_STORY_LANDMARK.id, ...onTicket },
      { text: kit.message("Ticket tour: body"), landmark: TICKET_BODY_LANDMARK.id, ...onTicket },
      { text: kit.message("Ticket tour: history"), landmark: TICKET_HISTORY_LANDMARK.id, ...onTicket },
      { text: kit.message("Ticket tour: work book"), landmark: TICKET_WORK_BOOK_LANDMARK.id, ...onTicket },
      { text: kit.message("Ticket tour: lock"), landmark: TICKET_LOCK_LANDMARK.id, ...onTicket },
    ],
  },
})

export const TASKBOARD_LANDMARKS = [
  ...TICKET_LANDMARKS,
  ...STORY_MAP_LANDMARKS,
  TASKBOARD_WHOLE_LANDMARK,
  PROJECT_LIST_LANDMARK,
  BOARD_SWITCH_LANDMARK,
  BOARD_LANES_LANDMARK,
  STORY_MAP_LANDMARK,
  PROJECT_CHECK_LANDMARK,
  PROJECT_GRIP_LANDMARK,
  PROJECT_CREATE_LANDMARK,
  PROJECT_IMPORT_LANDMARK,
  PROJECT_SETTINGS_LANDMARK,
  ...SETTINGS_LANDMARKS,
  TICKET_ADD_LANDMARK,
  LANE_TITLE_LANDMARK,
  LANE_SORT_LANDMARK,
  LANE_MAXIMIZE_LANDMARK,
  TICKET_CARD_LANDMARK,
]

export type * from "./map-landmarks"
export { TOUR_PRACTICE_PROJECT_MAKE, TOUR_PRACTICE_TICKET_ASSIGN, TOUR_PRACTICE_TICKET_MAKE } from "./practice"
export type * from "./settings-landmarks"
export type * from "./ticket-landmarks"
export { TOUR_PROJECT_MAKE, TOUR_SETTINGS, TOUR_STORY }
