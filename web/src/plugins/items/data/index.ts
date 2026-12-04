// データのプラグイン: 中に 2 次元の表を持ち、表かグラフで見せるアイテム（データ）と、その表を入れ替えるアクション、テーマキーの値の確かめ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { DATA_SET } from "./actions"
import { DATA_TOKENS_CHECK } from "./check"
import { DATA, DATA_EDIT_DIALOG, DATA_TOKENS } from "./data"
import {
  DATA_GRID,
  type DATA_GRID_CANCEL,
  type DATA_GRID_CLEAR,
  DATA_GRID_COMMANDS,
  type DATA_GRID_DOWN,
  type DATA_GRID_EDIT,
  type DATA_GRID_ENTER_DOWN,
  type DATA_GRID_ENTER_UP,
  DATA_GRID_KEY_SCOPE,
  DATA_GRID_KEYS,
  type DATA_GRID_LEFT,
  type DATA_GRID_NEXT,
  type DATA_GRID_PREVIOUS,
  type DATA_GRID_RIGHT,
  type DATA_GRID_SUBMIT,
  type DATA_GRID_UP,
  type DATA_ROW_ADD_ABOVE,
  type DATA_ROW_ADD_BELOW,
  type DATA_ROW_REMOVE,
} from "./grid"
import { kit } from "./kit"

export const DATA_PLUGIN = defineBuiltin(
  kit.plugin({
    items: [DATA],
    actions: [DATA_SET],
    dialogs: [DATA_EDIT_DIALOG],
    tokens: DATA_TOKENS,
    checks: [DATA_TOKENS_CHECK],
    commands: DATA_GRID_COMMANDS,
    keyScopes: [DATA_GRID_KEY_SCOPE],
    keys: DATA_GRID_KEYS,
    pluginStates: [DATA_GRID],
  }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/data:shape-data": typeof DATA
  }
  interface ActionTable {
    "@matomezu/data:data-set": typeof DATA_SET
  }
  interface DialogTable {
    "@matomezu/data:data-edit": typeof DATA_EDIT_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface CommandTable {
    "@matomezu/data:grid-up": typeof DATA_GRID_UP
    "@matomezu/data:grid-down": typeof DATA_GRID_DOWN
    "@matomezu/data:grid-left": typeof DATA_GRID_LEFT
    "@matomezu/data:grid-right": typeof DATA_GRID_RIGHT
    "@matomezu/data:grid-next": typeof DATA_GRID_NEXT
    "@matomezu/data:grid-previous": typeof DATA_GRID_PREVIOUS
    "@matomezu/data:grid-enter-down": typeof DATA_GRID_ENTER_DOWN
    "@matomezu/data:grid-enter-up": typeof DATA_GRID_ENTER_UP
    "@matomezu/data:grid-edit": typeof DATA_GRID_EDIT
    "@matomezu/data:grid-clear": typeof DATA_GRID_CLEAR
    "@matomezu/data:grid-cancel": typeof DATA_GRID_CANCEL
    "@matomezu/data:grid-submit": typeof DATA_GRID_SUBMIT
    "@matomezu/data:row-add-above": typeof DATA_ROW_ADD_ABOVE
    "@matomezu/data:row-add-below": typeof DATA_ROW_ADD_BELOW
    "@matomezu/data:row-remove": typeof DATA_ROW_REMOVE
  }
  interface PluginStateTable {
    "@matomezu/data:grid": typeof DATA_GRID
  }
  interface KeyScopeTable {
    "@matomezu/data:grid": typeof DATA_GRID_KEY_SCOPE // データの編集の選んだセルの入力Form
  }
}
