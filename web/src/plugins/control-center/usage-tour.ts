// コントロールセンターの使い方のツアー「画面のあらまし」と、そのスポットが指すランドマーク（コントロールセンターが描く物に付ける名前）
import { CONTROL_CENTER_SCREEN } from "./control-center"
import { kit } from "./kit"

// 利用者パネルの、郵便箱・書庫・プロジェクトなどの画面のボタンの並び
export const AREA_TILES_LANDMARK = kit.defineEnumValue({
  id: "area-tiles",
  enum: "@matomezu/base:landmark",
  title: "Control center screen buttons",
  aiDescription:
    "The row of buttons at the top left of the control center (mailbox, library, projects and so on): each shows its screen in the content area.",
  data: {},
})

// コントロールセンターの右の領域（コンテンツエリア）
export const CONTENT_AREA_LANDMARK = kit.defineEnumValue({
  id: "content-area-view",
  enum: "@matomezu/base:landmark",
  title: "Control center content area",
  aiDescription:
    "The right part of the control center, where the screen chosen by its buttons (projects, library, mailbox) is shown.",
  data: {},
})

// コントロールセンターの左の列の参加者リスト
export const PARTICIPANTS_LANDMARK = kit.defineEnumValue({
  id: "participants",
  enum: "@matomezu/base:landmark",
  title: "Participant list",
  aiDescription: "The list of workrooms and their AI participants in the left column of the control center.",
  data: {},
})

// 利用者パネルの、使い方のツアーの一覧を開く ?
export const USAGE_TOURS_LANDMARK = kit.defineEnumValue({
  id: "usage-tours-button",
  enum: "@matomezu/base:landmark",
  title: "Usage tours button",
  aiDescription:
    "The ? button at the top left of the control center, next to the global settings: it opens the list of usage tours.",
  data: {},
})

export const OVERVIEW_TOUR = kit.defineEnumValue({
  id: "overview-tour",
  enum: "@matomezu/base:usage-tour",
  title: "Screen overview",
  aiDescription: "A usage tour of the control center: its screen buttons, content area and participant list.",
  data: {
    screen: CONTROL_CENTER_SCREEN.id,
    spots: [
      { text: kit.message("Tour: control center") },
      { text: kit.message("Tour: screen buttons"), landmark: AREA_TILES_LANDMARK.id },
      { text: kit.message("Tour: content area"), landmark: CONTENT_AREA_LANDMARK.id },
      { text: kit.message("Tour: participants"), landmark: PARTICIPANTS_LANDMARK.id },
      { text: kit.message("Tour: right press") },
      { text: kit.message("Tour: book screen") },
      { text: kit.message("Tour: usage tours button"), landmark: USAGE_TOURS_LANDMARK.id },
    ],
  },
})

export const CONTROL_CENTER_LANDMARKS = [
  AREA_TILES_LANDMARK,
  CONTENT_AREA_LANDMARK,
  PARTICIPANTS_LANDMARK,
  USAGE_TOURS_LANDMARK,
]
