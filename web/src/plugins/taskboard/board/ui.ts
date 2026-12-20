// タスクボードのウィジェット: プロジェクトの画面のタスクボード
import { defineWidget } from "../../../plugin-api/ui"
import { CONTROL_CENTER_PROJECTS } from "../control-center-ids"
import { kit } from "../kit"
import { TICKET_CONTEXT } from "."
import { LANE_FRAMES, PLUGIN_FRAMES, STORY_MAP_FOOTER, WORKFLOW_VIEW } from "./slots"
import { TaskboardView } from "./TaskboardView"

export const TASKBOARD = defineWidget({
  id: kit.name("taskboard"),
  slots: [CONTROL_CENTER_PROJECTS],
  opens: [PLUGIN_FRAMES, LANE_FRAMES, STORY_MAP_FOOTER, WORKFLOW_VIEW],
  contextMenus: [TICKET_CONTEXT],
  view: TaskboardView,
})
