// ストーリーの地図の使い方のツアーのスポットが指すランドマーク。どれもツアー用のプロジェクトの物だけで、指すと、ストーリーの地図を出す
// （右の枠の物は、そのストーリーを選ぶ）。ref と準備は map-refs.tsx と tour-refs.tsx
import { kit } from "../kit"

const LANDMARK = "@matomezu/base:landmark"

export const STORY_MAP_SWITCH_LANDMARK = kit.defineEnumValue({
  id: "story-map-switch",
  enum: LANDMARK,
  title: "Story map button",
  aiDescription:
    "The story map button of the board switch, on the tour's task board. Pointing at it shows the story map. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_CARD_LANDMARK = kit.defineEnumValue({
  id: "story-card",
  enum: LANDMARK,
  title: "Story card",
  aiDescription:
    "A story card, the arrow from it and the card the arrow goes to, on the story map of the tour's task board. Pointing at it shows the story map. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_SIDE_LANDMARK = kit.defineEnumValue({
  id: "story-side",
  enum: LANDMARK,
  title: "Panel of a story",
  aiDescription:
    "The whole panel of the selected story, at the right of the story map of the tour's task board. Pointing at it shows the story map and selects the story. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_NUMBER_LANDMARK = kit.defineEnumValue({
  id: "story-number",
  enum: LANDMARK,
  title: "Number of a story",
  aiDescription:
    "The number of the story, at the top of the panel at the right of the story map of the tour's task board. Pointing at it shows the story map and selects the story. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_PROMPT_LANDMARK = kit.defineEnumValue({
  id: "story-prompt",
  enum: LANDMARK,
  title: "Story prompt button",
  aiDescription:
    "The button that writes the story prompt, in the panel at the right of the story map of the tour's task board. Pointing at it shows the story map and selects the story. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_BOARD_LANDMARK = kit.defineEnumValue({
  id: "story-board",
  enum: LANDMARK,
  title: "Show board button of a story",
  aiDescription:
    "The button that shows a project board with only the story's tickets, in the panel at the right of the story map of the tour's task board. Pointing at it shows the story map and selects the story. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_PROGRESS_LANDMARK = kit.defineEnumValue({
  id: "story-progress",
  enum: LANDMARK,
  title: "Progress of a story",
  aiDescription:
    "The progress of a story, in the panel at the right of the story map of the tour's task board. Pointing at it shows the story map and selects the story. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_FINISH_LANDMARK = kit.defineEnumValue({
  id: "story-finish",
  enum: LANDMARK,
  title: "Finish button of a story",
  aiDescription:
    "The button that finishes a story whose tickets are all done, in the panel at the right of the story map of the tour's task board. Pointing at it shows the story map and selects the story. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_NEW_LANDMARK = kit.defineEnumValue({
  id: "story-new",
  enum: LANDMARK,
  title: "Add story button",
  aiDescription:
    "The button under the story map of the tour's task board, which adds a story. Pointing at it shows the story map. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_MAP_ZOOM_LANDMARK = kit.defineEnumValue({
  id: "story-map-zoom",
  enum: LANDMARK,
  title: "Zoom of the story map",
  aiDescription:
    "The buttons that zoom the story map of the tour's task board and show the whole map. Pointing at it shows the story map. It is there only during the usage tour that makes that project.",
  data: {},
})

export const STORY_MAP_LANDMARKS = [
  STORY_MAP_SWITCH_LANDMARK,
  STORY_CARD_LANDMARK,
  STORY_SIDE_LANDMARK,
  STORY_NUMBER_LANDMARK,
  STORY_PROMPT_LANDMARK,
  STORY_BOARD_LANDMARK,
  STORY_PROGRESS_LANDMARK,
  STORY_FINISH_LANDMARK,
  STORY_NEW_LANDMARK,
  STORY_MAP_ZOOM_LANDMARK,
]
