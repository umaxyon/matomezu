// base の、利用者がパーツポジションで並べ替え・隠せるスロット・メニュー・右プレスボタンの並びと、項目を隠せる右クリックのメニュー（ui/arrangement.ts）。
// コーナーステータスは並べ替えだけ（隠すと、たたんだ伝言を開く道が無くなる）
import type { ContextMenuDef, MenuDef, PickerMenuDef, SlotDef } from "../../../ui/arrangement"
import { kit } from "../kit"

export const ARRANGED_SLOTS: readonly SlotDef[] = [
  { id: kit.name("stage-top"), title: kit.message("Stage top row"), arrange: "both" },
  { id: kit.name("stage-bottom"), title: kit.message("Stage bottom row"), arrange: "both" },
  { id: kit.name("stage-side"), title: kit.message("Stage side"), arrange: "both" },
  { id: kit.name("footer-menu-map"), title: kit.message("Footer menu: map"), arrange: "both" },
  { id: kit.name("footer-menu-split"), title: kit.message("Footer menu: split"), arrange: "both" },
  { id: kit.name("footer-menu-history"), title: kit.message("Footer menu: history"), arrange: "both" },
  { id: kit.name("footer-menu-basics"), title: kit.message("Footer menu: basics"), arrange: "both" },
  { id: kit.name("footer-menu-book-tools"), title: kit.message("Footer menu: book tools"), arrange: "both" },
  { id: kit.name("footer-menu-end"), title: kit.message("Footer menu: right end"), arrange: "both" },
  { id: kit.name("corner-statuses"), title: kit.message("Corner statuses"), arrange: "order" },
]

export const ARRANGED_MENUS: readonly MenuDef[] = [
  { id: kit.name("stage-menu"), title: kit.message("Stage menu"), arrange: "both" },
]

// UI マッピングの右プレスボタンの並び（pickerMenu）を、並べ替え・隠せる物として名乗る
export const ARRANGED_PICKER_MENU: PickerMenuDef = {
  id: kit.name("picker-menu"),
  title: kit.message("Right-press buttons"),
  arrange: "both",
}

export const ARRANGED_CONTEXT_MENUS: readonly ContextMenuDef[] = [
  { id: kit.name("library-entry-context"), title: kit.message("Right-click: library row") },
  { id: kit.name("library-reference-context"), title: kit.message("Right-click: library reference") },
  { id: kit.name("library-folder-context"), title: kit.message("Right-click: library folder") },
  { id: kit.name("library-add-page-menu"), title: kit.message("Library: new page menu"), kind: "button" },
  { id: kit.name("add-page-menu"), title: kit.message("Add page menu"), kind: "button" },
  { id: kit.name("footer-row-context"), title: kit.message("Right-click: footer row"), kind: "button" },
  { id: kit.name("page-context"), title: kit.message("Right-click: page") },
  { id: kit.name("binder-context"), title: kit.message("Right-click: binder") },
  { id: kit.name("reference-context"), title: kit.message("Right-click: reference") },
  { id: kit.name("page-list-context"), title: kit.message("Right-click: page list") },
]
