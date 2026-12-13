// プロジェクトを作る見た目: 作るダイアログのビューと、参加を受け入れたときのダイアログ（base のスロット participant-welcome-extras。id で名指す）に置く欄
import { defineWidget } from "../../../plugin-api/ui"
import { kit } from "../kit"
import { FirstProjectWelcome } from "./FirstProjectWelcome"

export { ProjectCreateButton } from "./ProjectCreateButton"
export { ProjectCreateDialog } from "./ProjectCreateDialog"

export const FIRST_PROJECT_WELCOME = defineWidget({
  id: kit.name("first-project-welcome"),
  slots: ["@matomezu/base:participant-welcome-extras"],
  view: FirstProjectWelcome,
})
