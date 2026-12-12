// 閉じたプロジェクトの見た目: base のスロット trash-tools（id で名指す）に置く［閉じたプロジェクト（N）］と、一覧のダイアログのビュー
import { defineWidget } from "../../../plugin-api/ui"
import { kit } from "../kit"
import { ClosedProjectsButton } from "./ClosedProjectsButton"

export { ClosedProjectsDialog } from "./ClosedProjectsDialog"

export const CLOSED_PROJECTS_BUTTON = defineWidget({
  id: kit.name("closed-projects-button"),
  slots: ["@matomezu/base:trash-tools"],
  view: ClosedProjectsButton,
})
