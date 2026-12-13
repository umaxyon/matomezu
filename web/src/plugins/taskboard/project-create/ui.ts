// プロジェクトを作る見た目: 作るダイアログのビューと、参加を受け入れたときのダイアログ（base のスロット participant-welcome-extras。id で名指す）に置くウェルカムステッパーと、ウェルカムステッパーの段「管理者」
import { defineWidget } from "../../../plugin-api/ui"
import { kit } from "../kit"
import { FIRST_PROJECT_STEPS } from "."
import { AdminStep } from "./AdminStep"
import { FirstProjectWelcome } from "./FirstProjectWelcome"

export { ProjectCreateButton } from "./ProjectCreateButton"
export { ProjectCreateDialog } from "./ProjectCreateDialog"

export const FIRST_PROJECT_WELCOME = defineWidget({
  id: kit.name("first-project-welcome"),
  slots: ["@matomezu/base:participant-welcome-extras"],
  opens: [FIRST_PROJECT_STEPS],
  view: FirstProjectWelcome,
})

export const FIRST_PROJECT_ADMIN_STEP = defineWidget({
  id: kit.name("first-project-admin-step"),
  slots: [FIRST_PROJECT_STEPS],
  title: kit.message("Step: Administrator"),
  view: AdminStep,
})
