// 箱のプラグイン: 箱のアイテム（ブロックを並べる四角）と内包ボックス（同じ見た目で子の形を持てる）と、ブロックのアクション・選んだブロックを消すコマンドとキー・編集のダイアログ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { BLOCK_ADD, BLOCK_MOVE, BLOCK_REMOVE, BLOCK_UPDATE } from "./actions"
import { BOX, BOX_BLOCKS_KEY_SCOPE, BOX_EDIT_DIALOG, BOX_TOKENS, NEST_BOX } from "./box"
import {
  BOX_DECORATE_BLOCK,
  BOX_DELETE_BLOCKS,
  BOX_KEYS,
  BOX_OPEN_SETTINGS,
  BOX_SET_BLOCK,
  BOX_SET_VALIGN,
} from "./commands"
import { kit } from "./kit"

export const BOX_PLUGIN = defineBuiltin(
  kit.plugin({
    items: [BOX, NEST_BOX],
    actions: [BLOCK_ADD, BLOCK_UPDATE, BLOCK_REMOVE, BLOCK_MOVE],
    commands: [BOX_SET_VALIGN, BOX_OPEN_SETTINGS, BOX_SET_BLOCK, BOX_DECORATE_BLOCK, BOX_DELETE_BLOCKS],
    keys: BOX_KEYS,
    keyScopes: [BOX_BLOCKS_KEY_SCOPE],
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
  interface CommandTable {
    "@matomezu/box:box-set-valign": typeof BOX_SET_VALIGN
    "@matomezu/box:box-open-settings": typeof BOX_OPEN_SETTINGS
    "@matomezu/box:box-set-block": typeof BOX_SET_BLOCK
    "@matomezu/box:box-decorate-block": typeof BOX_DECORATE_BLOCK
    "@matomezu/box:box-delete-blocks": typeof BOX_DELETE_BLOCKS
  }
  interface KeyScopeTable {
    "@matomezu/box:blocks": typeof BOX_BLOCKS_KEY_SCOPE // ブロックの並び（ブロックを押すと焦点が入る）のキー
  }
  interface DialogTable {
    "@matomezu/box:box-edit": typeof BOX_EDIT_DIALOG
  }
}
