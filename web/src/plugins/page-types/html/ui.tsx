// HTML のプラグインの見た目: ビューと、タイプのアイコン。末尾で、ビューが開く右クリックのメニューを core/catalog.ts に書き足す
import { definePluginUi } from "../../../plugin-api/ui"
import { HTML_PLUGIN } from "."
import { HTML, HTML_PRESENTATION } from "./html"
import { kit } from "./kit"
import { HtmlIcon } from "./type-icon"
import { HTML_VIEW } from "./view/ui"

export const HTML_UI = definePluginUi(HTML_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [{ id: kit.name("page-context"), title: kit.message("Right-click: HTML"), kind: "page" }],
  pageTypeIcons: { [HTML.id]: <HtmlIcon /> },
  presentationViews: { [HTML_PRESENTATION.id]: HTML_VIEW },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/html:page-context": Record<string, never> // 文書の上（何も受け取らない）
  }
}
