// 図面のプラグイン: 図面のページのタイプ。使うアイテム・アクション・設定の項目・プレゼンテーションは、ほかのプラグインの定義を id で選ぶ（drawing.ts）
import { defineBuiltin } from "../../../plugin-api/builtin"
import { PAGE_ALIGN, PAGE_ALIGN_COMMAND, PAGE_ALIGN_DIALOG } from "./actions"
import { DRAWING } from "./drawing"
import { kit } from "./kit"
import { DRAWING_NODE_ICON } from "./node-icon"
import { DRAWING_SETTINGS } from "./type-settings"

export const DRAWING_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [DRAWING],
    actions: [PAGE_ALIGN],
    commands: [DRAWING_SETTINGS, PAGE_ALIGN_COMMAND],
    dialogs: [PAGE_ALIGN_DIALOG],
    enumValues: [DRAWING_NODE_ICON],
  }),
)

declare module "../../../core/catalog" {
  interface EnumValueTable {
    "@matomezu/drawing:node-icon": typeof DRAWING_NODE_ICON
  }
  interface PageTypeTable {
    "@matomezu/drawing:drawing": typeof DRAWING
  }
  interface ActionTable {
    "@matomezu/drawing:page-align": typeof PAGE_ALIGN
  }
  interface CommandTable {
    "@matomezu/drawing:drawing-settings": typeof DRAWING_SETTINGS
    "@matomezu/drawing:page-align": typeof PAGE_ALIGN_COMMAND
  }
  interface DialogTable {
    "@matomezu/drawing:page-align": typeof PAGE_ALIGN_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
