// フローチャートのプラグイン: フローチャートのページのタイプと、流れの向きの設定の項目、自動で整列するアクションとコマンドと確認のダイアログ。
// 形・箱・線・プレゼンテーション・ほかの設定の項目は、ほかのプラグインの定義を id で選ぶ（flowchart.ts）
import { defineBuiltin } from "../../../plugin-api/builtin"
import { PAGE_ALIGN, PAGE_ALIGN_COMMAND, PAGE_ALIGN_DIALOG } from "./actions"
import { FLOW_DIRECTION, FLOWCHART } from "./flowchart"
import { kit } from "./kit"
import { FLOWCHART_NODE_ICON } from "./node-icon"
import { FLOWCHART_SETTINGS } from "./type-settings"

export const FLOWCHART_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [FLOWCHART],
    enumValues: [FLOWCHART_NODE_ICON],
    settings: [FLOW_DIRECTION],
    actions: [PAGE_ALIGN],
    commands: [FLOWCHART_SETTINGS, PAGE_ALIGN_COMMAND],
    dialogs: [PAGE_ALIGN_DIALOG],
  }),
)

declare module "../../../core/catalog" {
  interface EnumValueTable {
    "@matomezu/flowchart:node-icon": typeof FLOWCHART_NODE_ICON
  }
  interface PageTypeTable {
    "@matomezu/flowchart:flowchart": typeof FLOWCHART
  }
  interface SettingTable {
    "@matomezu/flowchart:flow-direction": typeof FLOW_DIRECTION
  }
  interface ActionTable {
    "@matomezu/flowchart:page-align": typeof PAGE_ALIGN
  }
  interface CommandTable {
    "@matomezu/flowchart:flowchart-settings": typeof FLOWCHART_SETTINGS
    "@matomezu/flowchart:page-align": typeof PAGE_ALIGN_COMMAND
  }
  interface DialogTable {
    "@matomezu/flowchart:page-align": typeof PAGE_ALIGN_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
