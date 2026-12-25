// 箱のプラグイン: 箱のアイテム（ブロックを並べる四角）と内包ボックス（同じ見た目で子の形を持てる）と注意書き（文字の色の帯で目立たせる文。notice.ts）と見出し（枠の無い太字。heading.ts）と、ブロックのアクション・選んだブロックを消すコマンドとキー・ブロックと見出しをその場で書くコマンドとキー・編集のダイアログ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { BLOCK_ADD, BLOCK_MOVE, BLOCK_REMOVE, BLOCK_UPDATE, BOX_VALIGN_SET } from "./actions"
import { BOX, BOX_BLOCKS_KEY_SCOPE, BOX_EDIT_DIALOG, BOX_TOKENS, NEST_BOX } from "./box"
import {
  BOX_DECORATE_BLOCK,
  BOX_DELETE_BLOCKS,
  BOX_KEYS,
  BOX_OPEN_SETTINGS,
  BOX_SET_BLOCK,
  BOX_SET_VALIGN,
} from "./commands"
import { HEADING } from "./heading"
import {
  HEADING_DRAFT,
  HEADING_KEY_SCOPE,
  HEADING_KEYS,
  HEADING_WRITE_END,
  HEADING_WRITE_KEY_SCOPE,
  HEADING_WRITE_START,
} from "./heading-write"
import {
  BOX_ADD_LOOK,
  BOX_ADD_WRITE,
  BOX_DRAFT,
  BOX_SET_ADD_LOOK,
  BOX_WRITE_END,
  BOX_WRITE_END_LINE,
  BOX_WRITE_KEY_SCOPE,
  BOX_WRITE_KEYS,
  BOX_WRITE_NEXT,
  BOX_WRITE_PREV,
  BOX_WRITE_START,
} from "./in-place"
import { kit } from "./kit"
import { NOTICE, NOTICE_EDIT_DIALOG } from "./notice"

export const BOX_PLUGIN = defineBuiltin(
  kit.plugin({
    items: [BOX, NEST_BOX, NOTICE, HEADING],
    actions: [BOX_VALIGN_SET, BLOCK_ADD, BLOCK_UPDATE, BLOCK_REMOVE, BLOCK_MOVE],
    commands: [
      BOX_SET_VALIGN,
      BOX_OPEN_SETTINGS,
      BOX_SET_BLOCK,
      BOX_DECORATE_BLOCK,
      BOX_DELETE_BLOCKS,
      BOX_WRITE_START,
      BOX_ADD_WRITE,
      BOX_WRITE_END,
      BOX_WRITE_END_LINE,
      BOX_SET_ADD_LOOK,
      BOX_WRITE_NEXT,
      BOX_WRITE_PREV,
      HEADING_WRITE_START,
      HEADING_WRITE_END,
    ],
    keys: [...BOX_KEYS, ...BOX_WRITE_KEYS, ...HEADING_KEYS],
    keyScopes: [BOX_BLOCKS_KEY_SCOPE, BOX_WRITE_KEY_SCOPE, HEADING_KEY_SCOPE, HEADING_WRITE_KEY_SCOPE],
    pluginStates: [BOX_DRAFT, BOX_ADD_LOOK, HEADING_DRAFT],
    dialogs: [BOX_EDIT_DIALOG, NOTICE_EDIT_DIALOG],
    tokens: BOX_TOKENS,
  }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/box:shape-box": typeof BOX
    "@matomezu/box:shape-nest-box": typeof NEST_BOX
    "@matomezu/box:shape-notice": typeof NOTICE
    "@matomezu/box:shape-heading": typeof HEADING
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface ActionTable {
    "@matomezu/box:box-valign-set": typeof BOX_VALIGN_SET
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
    "@matomezu/box:box-write-start": typeof BOX_WRITE_START
    "@matomezu/box:box-add-write": typeof BOX_ADD_WRITE
    "@matomezu/box:box-write-end": typeof BOX_WRITE_END
    "@matomezu/box:box-write-end-line": typeof BOX_WRITE_END_LINE
    "@matomezu/box:box-set-add-look": typeof BOX_SET_ADD_LOOK
    "@matomezu/box:box-write-next": typeof BOX_WRITE_NEXT
    "@matomezu/box:box-write-prev": typeof BOX_WRITE_PREV
    "@matomezu/box:heading-write-start": typeof HEADING_WRITE_START
    "@matomezu/box:heading-write-end": typeof HEADING_WRITE_END
  }
  interface KeyScopeTable {
    "@matomezu/box:blocks": typeof BOX_BLOCKS_KEY_SCOPE // ブロックの並び（ブロックを押すと焦点が入る）のキー
    "@matomezu/box:in-place": typeof BOX_WRITE_KEY_SCOPE // ブロックを書く入力Formのキー
    "@matomezu/box:heading": typeof HEADING_KEY_SCOPE // 見出しの要素のキー（Enter で書き始める）
    "@matomezu/box:heading-write": typeof HEADING_WRITE_KEY_SCOPE // 見出しを書く入力Formのキー
  }
  interface PluginStateTable {
    "@matomezu/box:in-place-draft": typeof BOX_DRAFT
    "@matomezu/box:add-look": typeof BOX_ADD_LOOK
    "@matomezu/box:heading-draft": typeof HEADING_DRAFT
  }
  interface DialogTable {
    "@matomezu/box:box-edit": typeof BOX_EDIT_DIALOG
    "@matomezu/box:notice-edit": typeof NOTICE_EDIT_DIALOG
  }
}
