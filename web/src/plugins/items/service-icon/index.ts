// サービスアイコンのプラグイン: 配布元の決めた絵を選んで置く形と、その追加・編集のダイアログ。絵そのものは、列挙に値を足したプラグインが配る
import { defineBuiltin } from "../../../plugin-api/builtin"
import { kit } from "./kit"
import { ADD_DIALOG, EDIT_DIALOG, SERVICE_ICON_SHAPE } from "./service-icon"

export const SERVICE_ICON_PLUGIN = defineBuiltin(
  kit.plugin({ items: [SERVICE_ICON_SHAPE], dialogs: [ADD_DIALOG, EDIT_DIALOG] }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/service-icon:shape-service-icon": typeof SERVICE_ICON_SHAPE
  }
  interface DialogTable {
    "@matomezu/service-icon:service-icon-add": typeof ADD_DIALOG
    "@matomezu/service-icon:service-icon-edit": typeof EDIT_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
