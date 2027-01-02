// 鳥のプラグイン: マスコットの鳥を選んで置く形と、その追加・編集のダイアログ。鳥の種類と配色と絵は base が持つ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { ADD_DIALOG, BIRD_SHAPE, EDIT_DIALOG } from "./bird"
import { kit } from "./kit"

export const BIRD_PLUGIN = defineBuiltin(kit.plugin({ items: [BIRD_SHAPE], dialogs: [ADD_DIALOG, EDIT_DIALOG] }))

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/bird:shape-bird": typeof BIRD_SHAPE
  }
  interface DialogTable {
    "@matomezu/bird:bird-add": typeof ADD_DIALOG
    "@matomezu/bird:bird-edit": typeof EDIT_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
