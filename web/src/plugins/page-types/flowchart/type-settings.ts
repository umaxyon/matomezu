// 紙の右クリックのメニューの「フローチャート設定…」: 開いているフローチャートのページを、base のタイプの設定のダイアログで開く
import { typeSettingsCommand } from "../../base"
import { FLOWCHART } from "./flowchart"
import { kit } from "./kit"

export const FLOWCHART_SETTINGS = kit.defineCommand({
  id: "flowchart-settings",
  title: "Flowchart settings…",
  ...typeSettingsCommand(FLOWCHART.id),
})
