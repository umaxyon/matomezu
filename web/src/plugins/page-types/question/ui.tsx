// クエスチョンのプラグインの見た目: クエスチョンのページのビューと、タイプのアイコン
import { definePluginUi } from "../../../plugin-api/ui"
import { QUESTION_PLUGIN } from "."
import { QUESTION, QUESTION_PRESENTATION } from "./question"
import { QuestionIcon } from "./type-icon"
import { QUESTION_VIEW } from "./view/ui"

export const QUESTION_UI = definePluginUi(QUESTION_PLUGIN, {
  pageTypeIcons: { [QUESTION.id]: <QuestionIcon /> },
  presentationViews: { [QUESTION_PRESENTATION.id]: QUESTION_VIEW },
})
