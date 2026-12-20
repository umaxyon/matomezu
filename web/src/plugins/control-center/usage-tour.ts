// コントロールセンターの使い方のツアー「画面のあらまし」と、そのスポットが指すランドマーク（コントロールセンターが描く物に付ける名前）
import { CONTROL_CENTER_SCREEN } from "./control-center"
import { kit } from "./kit"

// base の物（ほかのプラグインの定義は id で名指す）: ブックスクリーンと書庫の画面の定義、サンプルのフォルダで大きく出す作例のランドマーク
const BOOK_SCREEN = "@matomezu/base:book-screen"
const LIBRARY_SCREEN = "@matomezu/base:library-screen"
const SAMPLE_LOOK_LANDMARK = "@matomezu/base:sample-look"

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

// 利用者パネルの題の右の、全体設定の歯車と使い方のツアーの ? の組
export const TITLE_TOOLS_LANDMARK = kit.defineEnumValue({
  id: "title-tools",
  enum: "@matomezu/base:landmark",
  title: "Global settings and usage tours buttons",
  aiDescription:
    "The gear (global settings) and the ? (usage tours) at the top left of the control center, side by side.",
  data: {},
})

// 利用者パネルの画面のボタン 1 つずつ（コントロールセンターが置く画面の物と横断検索。指すと、その画面をコンテンツエリアに出す）
export const PROJECTS_BUTTON_LANDMARK = kit.defineEnumValue({
  id: "projects-button",
  enum: "@matomezu/base:landmark",
  title: "Projects button",
  aiDescription:
    "The projects button at the top left of the control center. Pointing at it shows the projects in the content area.",
  data: {},
})

export const MAILBOX_BUTTON_LANDMARK = kit.defineEnumValue({
  id: "mailbox-button",
  enum: "@matomezu/base:landmark",
  title: "Mailbox button",
  aiDescription:
    "The mailbox button at the top left of the control center. Pointing at it shows the mailbox in the content area.",
  data: {},
})

export const LIBRARY_BUTTON_LANDMARK = kit.defineEnumValue({
  id: "library-button",
  enum: "@matomezu/base:landmark",
  title: "Library button",
  aiDescription:
    "The library button at the top left of the control center. Pointing at it shows the library in the content area.",
  data: {},
})

export const WIDE_SEARCH_LANDMARK = kit.defineEnumValue({
  id: "wide-search-button",
  enum: "@matomezu/base:landmark",
  title: "Wide search button",
  aiDescription: "The wide search button at the top left of the control center: it searches books, tickets and more.",
  data: {},
})

// フッタフレームのワークルームの枠と、その中の会話を空にするよう頼む・退室させるボタン（指すと、選んでいなければ AI のいる最初のワークルームを選ぶ）
export const WORKROOM_FRAME_LANDMARK = kit.defineEnumValue({
  id: "workroom-frame",
  enum: "@matomezu/base:landmark",
  title: "Workroom frame",
  aiDescription:
    "The frame below the content area of the control center, showing the chosen workroom and its AI. Pointing at it chooses the first workroom with an AI, if none with an AI is chosen.",
  data: {},
})

export const WORKROOM_BUTTONS_LANDMARK = kit.defineEnumValue({
  id: "workroom-buttons",
  enum: "@matomezu/base:landmark",
  title: "Workroom frame buttons",
  aiDescription:
    "The buttons in the workroom frame to ask the AI to clear its conversation and to make it leave. Pointing at them chooses the first workroom with an AI, if none with an AI is chosen; with no AI they are not there.",
  data: {},
})

// 開いた右プレスメニューの絵（ツアー用のブックを作らない窓で見せる。絵は ui.tsx で結ぶ）
export const RIGHT_PRESS_PICTURE = kit.defineEnumValue({
  id: "right-press-picture",
  enum: "@matomezu/base:tour-picture",
  title: "Tour: right press picture",
  aiDescription: "A picture of the right press menu opened on a book screen: the minimap and the tools in a ring.",
  data: {},
})

const TOUR_BOOK_MAKE = "@matomezu/base:page-tour-book-make"

export const OVERVIEW_TOUR = kit.defineEnumValue({
  id: "overview-tour",
  enum: "@matomezu/base:usage-tour",
  title: "Screen overview",
  aiDescription:
    "A usage tour of the screen: the control center (its screen buttons, participants and workroom frame), the book screen and the right press menu, and where to find settings and the usage tours.",
  data: {
    order: 10,
    tourData: [TOUR_BOOK_MAKE],
    needsExamples: true,
    visitors: "without-tour-data",
    spots: [
      { text: kit.message("Tour: control center"), view: CONTROL_CENTER_SCREEN.id },
      { text: kit.message("Tour: projects"), landmark: PROJECTS_BUTTON_LANDMARK.id, view: CONTROL_CENTER_SCREEN.id },
      { text: kit.message("Tour: mailbox"), landmark: MAILBOX_BUTTON_LANDMARK.id, view: CONTROL_CENTER_SCREEN.id },
      { text: kit.message("Tour: library"), landmark: LIBRARY_BUTTON_LANDMARK.id, view: CONTROL_CENTER_SCREEN.id },
      { text: kit.message("Tour: wide search"), landmark: WIDE_SEARCH_LANDMARK.id, view: CONTROL_CENTER_SCREEN.id },
      { text: kit.message("Tour: participants"), landmark: PARTICIPANTS_LANDMARK.id, view: CONTROL_CENTER_SCREEN.id },
      {
        text: kit.message("Tour: workroom frame"),
        landmark: WORKROOM_FRAME_LANDMARK.id,
        view: CONTROL_CENTER_SCREEN.id,
      },
      {
        text: kit.message("Tour: workroom buttons"),
        landmark: WORKROOM_BUTTONS_LANDMARK.id,
        view: CONTROL_CENTER_SCREEN.id,
      },
      // ツアー用のブックを開いた、本物のブックスクリーンを見せる。ブックを作らない窓では、書庫のサンプルの図を大きく出して見せる
      {
        text: kit.message("Tour: book screen"),
        landmark: "@matomezu/base:stage-page",
        madeBook: TOUR_BOOK_MAKE,
        view: BOOK_SCREEN,
        withoutBook: { landmark: SAMPLE_LOOK_LANDMARK, view: LIBRARY_SCREEN },
      },
      // 右プレスメニューは、ツアー用のブックの上に開いて見せる。ブックを作らない窓では、開いた所の絵で見せる
      {
        text: kit.message("Tour: right press"),
        landmark: "@matomezu/base:right-press-menu",
        madeBook: TOUR_BOOK_MAKE,
        view: BOOK_SCREEN,
        picture: RIGHT_PRESS_PICTURE.id,
      },
      {
        text: kit.message("Tour: settings and usage tours"),
        landmark: TITLE_TOOLS_LANDMARK.id,
        view: CONTROL_CENTER_SCREEN.id,
      },
      { text: kit.message("Tour: end"), view: CONTROL_CENTER_SCREEN.id },
    ],
  },
})

export const CONTROL_CENTER_LANDMARKS = [
  AREA_TILES_LANDMARK,
  CONTENT_AREA_LANDMARK,
  PARTICIPANTS_LANDMARK,
  USAGE_TOURS_LANDMARK,
  TITLE_TOOLS_LANDMARK,
  PROJECTS_BUTTON_LANDMARK,
  MAILBOX_BUTTON_LANDMARK,
  LIBRARY_BUTTON_LANDMARK,
  WIDE_SEARCH_LANDMARK,
  WORKROOM_FRAME_LANDMARK,
  WORKROOM_BUTTONS_LANDMARK,
]
