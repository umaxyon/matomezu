// タスクボードの使い方のツアー「タスクボード」と、そのスポットが指すランドマーク（タスクボードが描く物に付ける名前）。
// スポットはコントロールセンターを窓に出して見せる。プロジェクトの画面を出すのと、一覧を開く・ボードを替えるのは、ランドマークの準備（tour-refs.tsx）
import { kit } from "../kit"

// ほかのプラグインの定義は id で名指す: base の列挙と、コントロールセンターのスクリーン（定義の表に無くても読めるよう、型を付けない）
const LANDMARK = "@matomezu/base:landmark"
const USAGE_TOUR = "@matomezu/base:usage-tour"
const CONTROL_CENTER_SCREEN = "@matomezu/control-center:screen"

// プロジェクトの画面のタスクボードの全体（プロジェクトが無ければ、その文と作るボタン）。指すと、コントロールセンターのコンテンツエリアにプロジェクトの画面を出す
export const TASKBOARD_WHOLE_LANDMARK = kit.defineEnumValue({
  id: "taskboard-whole",
  enum: LANDMARK,
  title: "Projects screen",
  aiDescription:
    "The task boards of the projects screen in the control center, one for each shown project. Pointing at it shows the projects in the content area.",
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

const view = CONTROL_CENTER_SCREEN

export const TASKBOARD_TOUR = kit.defineEnumValue({
  id: "taskboard-tour",
  enum: USAGE_TOUR,
  title: "Task board",
  aiDescription:
    "A usage tour of the task board: the projects screen, the project list, the board switch, the lanes, the story map, and assigning tickets to AIs.",
  data: {
    spots: [
      { text: kit.message("Taskboard tour: projects"), landmark: TASKBOARD_WHOLE_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: list"), landmark: PROJECT_LIST_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: switch"), landmark: BOARD_SWITCH_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: lanes"), landmark: BOARD_LANES_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: story map"), landmark: STORY_MAP_LANDMARK.id, view },
      { text: kit.message("Taskboard tour: assignee"), view },
    ],
  },
})

export const TASKBOARD_LANDMARKS = [
  TASKBOARD_WHOLE_LANDMARK,
  PROJECT_LIST_LANDMARK,
  BOARD_SWITCH_LANDMARK,
  BOARD_LANES_LANDMARK,
  STORY_MAP_LANDMARK,
]
