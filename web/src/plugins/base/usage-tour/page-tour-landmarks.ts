// 使い方のツアー「ページの直し方」のスポットが指すランドマーク（書庫の画面の［新規作成］と、ブックスクリーンの中の物に付ける名前）。
// 描くビューが useLandmarkRef で付ける。
// 値を足す列挙と分けて置くのは、これらのビューが読み込めるようにするため（ツアーの値は、アクションや作例を読み込む。page-tour.ts）
import { kit } from "../kit"
import { LANDMARK } from "../landmark/landmark"

export const LIBRARY_NEW_LANDMARK = kit.defineEnumValue({
  id: "library-new",
  enum: LANDMARK.id,
  title: "New buttons",
  aiDescription:
    "The buttons at the top of the library screen that make a new book, folder or page in the shown folder.",
  data: {},
})

export const STAGE_PAGE_LANDMARK = kit.defineEnumValue({
  id: "stage-page",
  enum: LANDMARK.id,
  title: "Page on the stage",
  aiDescription: "The stage of a book screen, where the opened page is shown and edited.",
  data: {},
})

export const TOOL_SWITCH_LANDMARK = kit.defineEnumValue({
  id: "tool-switch",
  enum: LANDMARK.id,
  title: "Tool switch",
  aiDescription: "The button at the bottom left of the stage that switches the tool (select, hand, bird tool).",
  data: {},
})

export const BOOK_NAME_LANDMARK = kit.defineEnumValue({
  id: "book-name",
  enum: LANDMARK.id,
  title: "Book name",
  aiDescription: "The name of the opened book under the stage: it opens the footer menu of the book.",
  data: {},
})

export const TOOLBOX_LANDMARK = kit.defineEnumValue({
  id: "toolbox",
  enum: LANDMARK.id,
  title: "Toolbox",
  aiDescription:
    "The buttons in the middle of the footer menu of the opened book that place a shape on the opened page. Pointing at them opens the menu.",
  data: {},
})

export const UNDO_REDO_LANDMARK = kit.defineEnumValue({
  id: "undo-redo",
  enum: LANDMARK.id,
  title: "Undo and redo",
  aiDescription: "The undo and redo buttons in the footer menu of the opened book. Pointing at them opens the menu.",
  data: {},
})

export const BIRD_TOOL_LANDMARK = kit.defineEnumValue({
  id: "bird-tool",
  enum: LANDMARK.id,
  title: "Bird tool",
  aiDescription:
    "The bird tool in the tool switch: with it, the user presses something on the page to leave a note or a mark for an AI.",
  data: {},
})

// 鳥ツールで選んだ物と、その上を歩く鳥。指すと、鳥ツールに替えて、ページの物 1 つに AI に伝えるスタンドを開く
export const BIRD_TOLD_LANDMARK = kit.defineEnumValue({
  id: "bird-told",
  enum: LANDMARK.id,
  title: "Thing picked with the bird tool",
  aiDescription:
    "Something on the opened page picked with the bird tool, with the bird on it. Pointing at it switches to the bird tool, picks one thing of the page and opens the box to write to an AI beside it (nothing is sent). It shows only while an AI has joined.",
  data: {},
})

export const TELL_STAND_LANDMARK = kit.defineEnumValue({
  id: "tell-stand",
  enum: LANDMARK.id,
  title: "Box to tell an AI",
  aiDescription:
    "The box that opens beside what was picked with the bird tool, to write to an AI. It is on the screen only while it is open: to show it, point at bird-told instead.",
  data: {},
})

export const PAGE_TABS_LANDMARK = kit.defineEnumValue({
  id: "page-tabs",
  enum: LANDMARK.id,
  title: "Page tabs",
  aiDescription: "The tabs of the pages of the opened book, at the bottom of a book screen.",
  data: {},
})

// ブックスクリーンの下のフッタ行（ブック名とページのタブの並び）
export const FOOTER_ROW_LANDMARK = kit.defineEnumValue({
  id: "footer-row",
  enum: LANDMARK.id,
  title: "Footer row",
  aiDescription: "The row at the bottom of a book screen: the book's name, and the tabs of its pages.",
  data: {},
})

// フッタ行の＋。指すと、タイプを選ぶメニューを開く
export const ADD_PAGE_LANDMARK = kit.defineEnumValue({
  id: "add-page",
  enum: LANDMARK.id,
  title: "Add page button",
  aiDescription:
    "The + button after the page tabs of a book screen. Pointing at it opens its menu, where the type of the new page is chosen.",
  data: {},
})

// 開いている右クリックのメニュー・ボタンのメニュー（＋を指すと、＋と一緒に見せる）
export const OPENED_MENU_LANDMARK = kit.defineEnumValue({
  id: "opened-menu",
  enum: LANDMARK.id,
  title: "Open menu",
  aiDescription:
    "The menu that is open now (a right-click menu, or the menu a button opened). It is on the screen only while one is open: to show the menu of the + button, point at add-page instead.",
  data: {},
})

// ブックスクリーンの真ん中に開いた右プレスメニュー（道具の輪とミニマップ）。指すと開き、離れると閉じる
export const RIGHT_PRESS_MENU_LANDMARK = kit.defineEnumValue({
  id: "right-press-menu",
  enum: LANDMARK.id,
  title: "Right-press menu",
  aiDescription:
    "The right press menu opened on the stage of a book screen: the tools in a ring and the minimap. Pointing at it opens the menu in the middle of the stage; it closes when the tour leaves it.",
  data: {},
})

export const PAGE_TOUR_LANDMARKS = [
  RIGHT_PRESS_MENU_LANDMARK,
  LIBRARY_NEW_LANDMARK,
  STAGE_PAGE_LANDMARK,
  TOOL_SWITCH_LANDMARK,
  BOOK_NAME_LANDMARK,
  TOOLBOX_LANDMARK,
  UNDO_REDO_LANDMARK,
  BIRD_TOOL_LANDMARK,
  BIRD_TOLD_LANDMARK,
  TELL_STAND_LANDMARK,
  PAGE_TABS_LANDMARK,
  FOOTER_ROW_LANDMARK,
  ADD_PAGE_LANDMARK,
  OPENED_MENU_LANDMARK,
]
