// 検索の見た目: 検索ダイアログのウィジェット（根のスロット）
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { SearchDialogHost } from "./SearchDialog"

export const SEARCH_DIALOG = defineWidget({ id: kit.name("search-dialog"), slots: ["root"], view: SearchDialogHost })

export type { SearchHit } from "./find"
export type { SearchLit } from "./highlights"
export {
  SEARCH_CURRENT_HIGHLIGHT,
  SEARCH_HIGHLIGHT,
  useSearchHits,
  useSearchLit,
  useSearchOpen,
  useSearchPick,
} from "./highlights"
export type { PieceHit } from "./search"
