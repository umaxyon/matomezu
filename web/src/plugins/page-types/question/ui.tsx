// クエスチョンのプラグインの見た目: クエスチョンのページのビューと、タイプのアイコン
import { definePluginUi } from "../../../plugin-api/ui"
import { QUESTION_PLUGIN } from "."
import { kit } from "./kit"
import { QUESTION, QUESTION_PRESENTATION } from "./question"
import { QuestionIcon } from "./type-icon"
import { QUESTION_VIEW } from "./view/ui"

export const QUESTION_UI = definePluginUi(QUESTION_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [{ id: kit.name("question-context"), title: kit.message("Right-click: question") }],
  pageTypeIcons: { [QUESTION.id]: <QuestionIcon /> },
  presentationViews: { [QUESTION_PRESENTATION.id]: QUESTION_VIEW },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/question:question-context": Record<string, never> // クエスチョンのビュー（書く所のほか。何も受け取らない）
  }
}
