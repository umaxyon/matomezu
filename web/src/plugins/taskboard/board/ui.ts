// タスクボードのウィジェット: プロジェクトの画面のタスクボード
import { defineWidget } from "../../../plugin-api/ui"
import { CONTROL_CENTER_PROJECTS } from "../control-center-ids"
import { kit } from "../kit"
import { PROJECT_SETTINGS_GENERAL } from "../project-settings"
import { TICKET_CONTEXT } from "."
import { PLUGIN_FRAMES } from "./slots"
import { TaskboardView } from "./TaskboardView"

export const TASKBOARD = defineWidget({
  id: kit.name("taskboard"),
  slots: [CONTROL_CENTER_PROJECTS],
  opens: [PLUGIN_FRAMES, PROJECT_SETTINGS_GENERAL], // 歯車で開くプロジェクトの設定のダイアログが、全般のタブの末尾に描く
  contextMenus: [TICKET_CONTEXT],
  view: TaskboardView,
})
