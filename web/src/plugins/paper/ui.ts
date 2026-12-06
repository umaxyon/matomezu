// 紙のプラグインの見た目: 紙のビュー。末尾で、紙のビューが開く右クリックのメニューを core/catalog.ts に書き足す
import type { Point } from "../../plugin-api"
import { definePluginUi } from "../../plugin-api/ui"
import { PASTE_ICON } from "../base/ui"
import { PAPER_PLUGIN } from "."
import { kit } from "./kit"
import { PAPER } from "./paper"
import { PAPER_PASTE_AT } from "./placing"
import { PAPER_VIEW } from "./view/ui"

export const PAPER_UI = definePluginUi(PAPER_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [
    { id: kit.name("paper-context"), title: kit.message("Right-click: paper") },
    { id: kit.name("item-context"), title: kit.message("Right-click: item") },
  ],
  presentationViews: { [PAPER.id]: PAPER_VIEW },
  commandIcons: { [PAPER_PASTE_AT.id]: PASTE_ICON },
})

declare module "../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/paper:paper-context": { pointer?: Point } // 紙の画面（右クリックした所。表示領域の左上から）
    "@matomezu/paper:item-context": { item: string } // 置いたアイテム（右クリックしたアイテムの id）
  }
}
