// HTML のプラグイン: AI が書き、画面では読むだけの HTML のページのタイプと、そのプレゼンテーション（ステージに紙を置かない）。
// 紙の色の設定の項目と、ページの設定のダイアログは base の物を使う
import { defineBuiltin } from "../../../plugin-api/builtin"
import { HTML, HTML_PRESENTATION } from "./html"
import { kit } from "./kit"

export const HTML_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [HTML],
    presentations: [HTML_PRESENTATION],
  }),
)

declare module "../../../core/catalog" {
  interface PageTypeTable {
    "@matomezu/html:html": typeof HTML
  }
  interface PresentationTable {
    "@matomezu/html:html": typeof HTML_PRESENTATION
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
