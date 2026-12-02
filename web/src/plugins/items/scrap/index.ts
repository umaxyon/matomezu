// スクラップボックスのプラグイン: スクラップ（base の ScrapSchema）を見せる枠の形と、その編集のダイアログ（scrap-box.ts）を集める
import { defineBuiltin } from "../../../plugin-api/builtin"
import { kit } from "./kit"
import { SCRAP_BOX, SCRAP_BOX_EDIT_DIALOG } from "./scrap-box"

export { SCRAP_BOX, SCRAP_BOX_EDIT_DIALOG } from "./scrap-box"

export const SCRAP_BOX_PLUGIN = defineBuiltin(kit.plugin({ items: [SCRAP_BOX], dialogs: [SCRAP_BOX_EDIT_DIALOG] }))

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/scrap:shape-scrap-box": typeof SCRAP_BOX
  }
  interface DialogTable {
    "@matomezu/scrap:scrap-box-edit": typeof SCRAP_BOX_EDIT_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
