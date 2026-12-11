// ページを足す・変えるときの、AI への断りの文（page-add・page-update が使う）
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import { translate } from "../../../core/i18n/i18n"
import type { PaperChoice } from "../../../core/paper"
import { kit } from "../kit"
import type { PageProblem } from "./page-problems"
import type { PaperOptions } from "./pages"

// 紙と向き choice が、選べる物 choices に無いときの断り
export const paperDeclined = (choice: PaperChoice, choices: PaperOptions): Declined => ({
  declined: `paper: ${choice.paper} ${choice.orientation} cannot be chosen here (papers: ${choices.papers.join(", ") || "none"}; orientations: ${choices.orientations.join(", ") || "none"})`,
})

// 紙の効かないタイプ type のページに、紙か向きを渡したときの断り
export const paperUnusedDeclined = (type: string): Declined => ({
  declined: `paper: ${type} pages do not use paper, so they take no paper or orientation`,
})

// 増やす向き grows を、タイプ type のページで選べないときの断り
export const growsDeclined = (type: string, grows: unknown): Declined => ({
  declined: `grows: ${String(grows)} cannot be chosen for ${type} pages (grows of the page type in actions)`,
})

// ページの問題 problem の断り（タイプが文を添えていれば、その英語の文。画面には、その文か、問題が出るという文）
export const problemDeclined = (catalog: CoreCatalog, problem: PageProblem): Declined => ({
  declined: problem.message
    ? `the page would have a problem: ${translate(catalog.messages, "en", problem.message)}`
    : "the page would have a problem its page type does not allow",
  message: problem.message ?? kit.message("The page would have a problem"),
})
