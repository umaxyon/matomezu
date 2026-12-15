// クエスチョンのビューが使う、base のページを開くコマンドと、アンサーシートに答えを書く・決着させる・相談をやめるアクション
import type { ActionId, CommandId } from "../../../../plugin-api"

export const PAGE_OPEN = "@matomezu/base:page-open" satisfies CommandId
export const ANSWER = "@matomezu/base:answer-sheet-answer" satisfies ActionId
// 使い方のツアーの間のサブミット
export const TOUR_SUBMIT = "@matomezu/base:tour-answer-sheet-submit" satisfies ActionId
export const SETTLE = "@matomezu/base:answer-sheet-settle" satisfies ActionId
export const CONSULT_STOP = "@matomezu/base:answer-sheet-consult-stop" satisfies ActionId
