// ブック名のウィジェット: ステージで開いているブックの名前と、乗ると上がるフッタメニュー（中は地図・履歴・基本・ブックの道具のスロット。footer-menu/）。
// 名前の枠の中、名前の前にスロット book-name-head（BOOK_NAME_HEAD）を、名前の後ろにスロット book-name-tail（BOOK_NAME_TAIL）を開ける
import { defineWidget } from "../../../ui/layout"
import { FOOTER_MENU_SLOTS } from "../footer-menu/footer-menu"
import { kit } from "../kit"
import { STAGE_SLOTS } from "../workspace/ui"
import { BookName } from "./BookName"
import { BOOK_NAME_HEAD, BOOK_NAME_TAIL } from "./head"

export const BOOK_NAME = defineWidget({
  id: kit.name("book-name"),
  title: kit.message("Book title"),
  slots: STAGE_SLOTS,
  opens: [...FOOTER_MENU_SLOTS, BOOK_NAME_HEAD, BOOK_NAME_TAIL],
  view: BookName,
})
