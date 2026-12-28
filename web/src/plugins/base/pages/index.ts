// ページとバインダ: ブックの並びのページとバインダを足す・動かす・消す・変える・複製するアクションと、参照エントリを置く・消すアクションと、ページのフィールド・ページの問題・可変ページのノーマライズステップ。
// ページ・バインダ・参照エントリを作る・開く・変える・消すコマンドと、そのダイアログ（commands.ts）。ページタブとページ一覧は page-tabs/
export { addPageIn } from "./add-page"
export { AI_DRAWN_CHECK, type AiDrawn, type AiDrawnDef, type AiDrawnPage, aiDrawnOfPage, NO_AI_DRAWN } from "./ai-drawn"
export {
  AI_FIELDS_OUTLINE_CHECK,
  type AiFieldOutline,
  type AiFieldsOutlineDef,
  type AiOutlinedPage,
  fieldItemOf,
  withFieldsOutlined,
} from "./ai-fields-outline"
export { AI_WRITTEN, isAiWritten } from "./ai-written"
export { BINDER_DUPLICATE, BINDER_MOVE, BINDER_REMOVE, BINDER_UPDATE } from "./binders"
export {
  BINDER_DELETE,
  BINDER_DELETE_DIALOG,
  BINDER_DUPLICATE_COMMAND,
  BINDER_OPEN,
  BINDER_SETTINGS,
  BINDER_SETTINGS_DIALOG,
  BINDER_SETTINGS_OPENED,
  BOOK_SETTINGS,
  NEW_PAGE_DIALOG,
  PAGE_ADD_AFTER,
  PAGE_BOOK_SETTINGS,
  PAGE_BOOK_SETTINGS_DIALOG,
  PAGE_DELETE,
  PAGE_DELETE_DIALOG,
  PAGE_DUPLICATE_COMMAND,
  PAGE_NEW,
  PAGE_NEW_IN_FOLDER,
  PAGE_OPEN,
  PAGE_SETTINGS,
  PAGE_SETTINGS_OF,
  type PageBookSettingsArgs,
  REFERENCE_DELETE,
  REFERENCE_OPEN,
  REFERENCE_SOURCE,
  TYPE_SETTINGS_DIALOG,
  typeSettingsCommand,
} from "./commands"
export { type NewPageArgs, type NewPageResult, type NotWritten, PAGE_ADD, pageAddedTo } from "./page-add"
export { PAGE_DUPLICATE } from "./page-duplicate"
export { type PageFieldsWay, pageFieldsWay } from "./page-fields"
export { PAGE_MOVE } from "./page-move"
export type { PageProblem } from "./page-problems"
export { PAGE_REMOVE } from "./page-remove"
export { pageTypeShapes } from "./page-shapes"
export { PAGE_UPDATE } from "./page-update"
export { PAGES_UPDATE } from "./pages-update"
export { REFERENCE_ADD, REFERENCE_MOVE, REFERENCE_REMOVE } from "./references"
export { PAGE_STAYS } from "./stays"
export { occursOnce, wholeTextFields } from "./text-fields"
export { VARIABLE_PAGES } from "./variable-pages"
