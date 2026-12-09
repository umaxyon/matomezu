// データのプラグイン: 中に 2 次元の表を持ち、表かグラフで見せるアイテム（データ）と、その表を入れ替えるアクション、テーマキーの値の確かめ
import { defineBuiltin } from "../../../plugin-api/builtin"
import { DATA, DATA_EDIT_DIALOG, DATA_SET, DATA_TOKENS, DATA_TOKENS_CHECK } from "./chart"
import {
  DATA_GRID,
  type DATA_GRID_CANCEL,
  type DATA_GRID_CLEAR,
  DATA_GRID_COMMANDS,
  type DATA_GRID_COMMIT_DOWN,
  type DATA_GRID_COMMIT_UP,
  type DATA_GRID_DOWN,
  type DATA_GRID_EDIT,
  DATA_GRID_KEY_SCOPE,
  DATA_GRID_KEYS,
  type DATA_GRID_LEFT,
  type DATA_GRID_NEXT,
  type DATA_GRID_PREVIOUS,
  type DATA_GRID_RIGHT,
  type DATA_GRID_UP,
  type DATA_ROW_ADD_ABOVE,
  type DATA_ROW_ADD_BELOW,
  type DATA_ROW_REMOVE,
  DATASET,
  DATASET_PRESENTATION,
  type DATASET_ROW_ADD_ABOVE,
  type DATASET_ROW_ADD_BELOW,
  type DATASET_ROW_REMOVE,
  DATASET_SHEET,
  type DATASET_SHEET_CANCEL,
  type DATASET_SHEET_CLEAR,
  DATASET_SHEET_COMMANDS,
  type DATASET_SHEET_COMMIT_DOWN,
  type DATASET_SHEET_COMMIT_UP,
  type DATASET_SHEET_DOWN,
  type DATASET_SHEET_EDIT,
  DATASET_SHEET_KEY_SCOPE,
  DATASET_SHEET_KEYS,
  type DATASET_SHEET_LEFT,
  type DATASET_SHEET_NEXT,
  type DATASET_SHEET_PASTE,
  type DATASET_SHEET_PREVIOUS,
  type DATASET_SHEET_REPLACE,
  type DATASET_SHEET_RIGHT,
  type DATASET_SHEET_SELECT,
  type DATASET_SHEET_SETTLE,
  type DATASET_SHEET_TYPE,
  type DATASET_SHEET_UP,
  DATASETS,
} from "./dataset"
import { kit } from "./kit"

export const DATA_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [DATASET],
    presentations: [DATASET_PRESENTATION],
    systemFolders: [DATASETS],
    items: [DATA],
    actions: [DATA_SET],
    dialogs: [DATA_EDIT_DIALOG],
    tokens: DATA_TOKENS,
    checks: [DATA_TOKENS_CHECK],
    commands: [...DATA_GRID_COMMANDS, ...DATASET_SHEET_COMMANDS],
    keyScopes: [DATA_GRID_KEY_SCOPE, DATASET_SHEET_KEY_SCOPE],
    keys: [...DATA_GRID_KEYS, ...DATASET_SHEET_KEYS],
    pluginStates: [DATA_GRID, DATASET_SHEET],
  }),
)

declare module "../../../core/catalog" {
  interface PageTypeTable {
    "@matomezu/data:dataset": typeof DATASET
  }
  interface PresentationTable {
    "@matomezu/data:dataset": typeof DATASET_PRESENTATION
  }
  interface SystemFolderTable {
    "@matomezu/data:datasets": typeof DATASETS
  }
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
    "@matomezu/data:grid-commit-down": typeof DATA_GRID_COMMIT_DOWN
    "@matomezu/data:grid-commit-up": typeof DATA_GRID_COMMIT_UP
    "@matomezu/data:grid-edit": typeof DATA_GRID_EDIT
    "@matomezu/data:grid-clear": typeof DATA_GRID_CLEAR
    "@matomezu/data:grid-cancel": typeof DATA_GRID_CANCEL
    "@matomezu/data:row-add-above": typeof DATA_ROW_ADD_ABOVE
    "@matomezu/data:row-add-below": typeof DATA_ROW_ADD_BELOW
    "@matomezu/data:row-remove": typeof DATA_ROW_REMOVE
    "@matomezu/data:sheet-up": typeof DATASET_SHEET_UP
    "@matomezu/data:sheet-down": typeof DATASET_SHEET_DOWN
    "@matomezu/data:sheet-left": typeof DATASET_SHEET_LEFT
    "@matomezu/data:sheet-right": typeof DATASET_SHEET_RIGHT
    "@matomezu/data:sheet-next": typeof DATASET_SHEET_NEXT
    "@matomezu/data:sheet-previous": typeof DATASET_SHEET_PREVIOUS
    "@matomezu/data:sheet-commit-down": typeof DATASET_SHEET_COMMIT_DOWN
    "@matomezu/data:sheet-commit-up": typeof DATASET_SHEET_COMMIT_UP
    "@matomezu/data:sheet-edit": typeof DATASET_SHEET_EDIT
    "@matomezu/data:sheet-clear": typeof DATASET_SHEET_CLEAR
    "@matomezu/data:sheet-cancel": typeof DATASET_SHEET_CANCEL
    "@matomezu/data:sheet-type": typeof DATASET_SHEET_TYPE
    "@matomezu/data:sheet-replace": typeof DATASET_SHEET_REPLACE
    "@matomezu/data:sheet-settle": typeof DATASET_SHEET_SETTLE
    "@matomezu/data:sheet-select": typeof DATASET_SHEET_SELECT
    "@matomezu/data:sheet-paste": typeof DATASET_SHEET_PASTE
    "@matomezu/data:sheet-row-add-above": typeof DATASET_ROW_ADD_ABOVE
    "@matomezu/data:sheet-row-add-below": typeof DATASET_ROW_ADD_BELOW
    "@matomezu/data:sheet-row-remove": typeof DATASET_ROW_REMOVE
  }
  interface PluginStateTable {
    "@matomezu/data:grid": typeof DATA_GRID
    "@matomezu/data:sheet": typeof DATASET_SHEET
  }
  interface KeyScopeTable {
    "@matomezu/data:grid": typeof DATA_GRID_KEY_SCOPE // データの編集の選んだセルの入力Form
    "@matomezu/data:sheet": typeof DATASET_SHEET_KEY_SCOPE // データセットの選んだセルの入力Form
  }
}
