// プロジェクトの一覧のウィジェット: コントロールセンターのサイドカラム
import { defineWidget } from "../../../plugin-api/ui"
import { SIDE_COLUMN } from "../control-center-ids"
import { kit } from "../kit"
import { ProjectListView } from "./ProjectListView"

export const PROJECT_LIST = defineWidget({
  id: kit.name("project-list"),
  title: kit.message("Project list"),
  slots: [SIDE_COLUMN],
  view: ProjectListView,
})
