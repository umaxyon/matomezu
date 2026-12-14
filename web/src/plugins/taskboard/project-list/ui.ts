// プロジェクトの一覧のウィジェット: コントロールセンターの左の列
import { defineWidget } from "../../../plugin-api/ui"
import { LEFT_COLUMN } from "../control-center-ids"
import { kit } from "../kit"
import { ProjectListView } from "./ProjectListView"

export const PROJECT_LIST = defineWidget({
  id: kit.name("project-list"),
  title: kit.message("Project list"),
  slots: [LEFT_COLUMN],
  view: ProjectListView,
})
