// 紙のプラグインの見た目: 紙のビュー。末尾で、紙のビューが開く右クリックのメニューを core/catalog.ts に書き足す
import type { Point } from "../../plugin-api"
import { definePluginUi } from "../../plugin-api/ui"
import { MENU_ICONS } from "../base/ui"
import { PAPER_PLUGIN } from "."
import { kit } from "./kit"
import { PAPER } from "./paper"
import { PAPER_PASTE_AT } from "./placing"
import { PAPER_VIEW } from "./view/ui"

export const PAPER_UI = definePluginUi(PAPER_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [
    { id: kit.name("paper-context"), title: kit.message("Right-click: paper"), kind: "page" },
    { id: kit.name("item-context"), title: kit.message("Right-click: item") },
  ],
  presentationViews: { [PAPER.id]: PAPER_VIEW },
  commandIcons: {
    [PAPER_PASTE_AT.id]: MENU_ICONS.paste,
    [kit.name("paper-edit")]: MENU_ICONS.settings,
    [kit.name("paper-cut")]: MENU_ICONS.cut,
    [kit.name("paper-copy")]: MENU_ICONS.copy,
    [kit.name("paper-paste")]: MENU_ICONS.paste,
    [kit.name("paper-duplicate")]: MENU_ICONS.duplicate,
    [kit.name("paper-delete")]: MENU_ICONS.delete,
  },
})

declare module "../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/paper:paper-context": { pointer?: Point } // 紙の画面（右クリックした所。表示領域の左上から）
    "@matomezu/paper:item-context": { item: string } // 置いたアイテム（右クリックしたアイテムの id）
  }
}
