// 箱のプラグイン: 箱のアイテム（ブロックを並べる四角）と内包ボックス（同じ見た目で子の形を持てる）と、その編集のダイアログ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { BLOCK_ADD, BLOCK_MOVE, BLOCK_REMOVE, BLOCK_UPDATE } from "./actions"
import { BOX, BOX_EDIT_DIALOG, BOX_TOKENS, NEST_BOX } from "./box"
import { kit } from "./kit"

export const BOX_PLUGIN = defineBuiltin(
  kit.plugin({
    items: [BOX, NEST_BOX],
    actions: [BLOCK_ADD, BLOCK_UPDATE, BLOCK_REMOVE, BLOCK_MOVE],
    dialogs: [BOX_EDIT_DIALOG],
    tokens: BOX_TOKENS,
  }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/box:shape-box": typeof BOX
    "@matomezu/box:shape-nest-box": typeof NEST_BOX
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface ActionTable {
    "@matomezu/box:block-add": typeof BLOCK_ADD
    "@matomezu/box:block-update": typeof BLOCK_UPDATE
    "@matomezu/box:block-remove": typeof BLOCK_REMOVE
    "@matomezu/box:block-move": typeof BLOCK_MOVE
  }
  interface DialogTable {
    "@matomezu/box:box-edit": typeof BOX_EDIT_DIALOG
  }
}
