// データのプラグイン: 2 次元の表を持つページのタイプ（データセット）とそれを置くシステムフォルダ、データセットを指して表かグラフで見せるアイテム（チャート）、表を直すコマンドとデータセットを指すコマンド、テーマキーの値の確かめ
import { defineBuiltin } from "../../../plugin-api/builtin"
import {
  CHART,
  CHART_DATASET_COMMANDS,
  type CHART_DATASET_NEW,
  type CHART_DATASET_OPEN,
  type CHART_DATASET_SET,
  CHART_EDIT_DIALOG,
  CHART_TOKENS,
  CHART_TOKENS_CHECK,
} from "./chart"
import {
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
    items: [CHART],
    dialogs: [CHART_EDIT_DIALOG],
    tokens: CHART_TOKENS,
    checks: [CHART_TOKENS_CHECK],
    commands: [...CHART_DATASET_COMMANDS, ...DATASET_SHEET_COMMANDS],
    keyScopes: [DATASET_SHEET_KEY_SCOPE],
    keys: [...DATASET_SHEET_KEYS],
    pluginStates: [DATASET_SHEET],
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
    "@matomezu/data:shape-data": typeof CHART
  }
  interface DialogTable {
    "@matomezu/data:data-edit": typeof CHART_EDIT_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface CommandTable {
    "@matomezu/data:chart-dataset-open": typeof CHART_DATASET_OPEN
    "@matomezu/data:chart-dataset-new": typeof CHART_DATASET_NEW
    "@matomezu/data:chart-dataset-set": typeof CHART_DATASET_SET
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
    "@matomezu/data:sheet": typeof DATASET_SHEET
  }
  interface KeyScopeTable {
    "@matomezu/data:sheet": typeof DATASET_SHEET_KEY_SCOPE // データセットの選んだセルの入力Form
  }
}
