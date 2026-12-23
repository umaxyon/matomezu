// サブミットを押したステージの覆い: 控えの id と、消えたクエスチョンのページと、送った様子を覚える（ステージの範囲。画面の場所に入れないので、ステージを閉じる・読み直すと消える）。
// クエスチョンが消えてステージが隣のページへ移ったのでは消さず、そのあとステージのページが替わったら（利用者が開いた・AI が見せた・戻る、どれでも）消す。［閉じる］でも消す。
// 断られるとクエスチョンが戻るので、戻ったページを覚え、そのページから替わったら消す
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { type AnswerSheet, sheetAwaits, sheetTakesAnswers } from "./sheet"

// まだ隣のページを見ていない印
export const NOT_SEEN = ""

// 送った様子: 常駐の答えを待っている・受け取られた・常駐が断った・画面で断った（答えを直さないと送れない）
export type SubmitStage = "sending" | "submitted" | "refused" | "recheck"

export interface SubmittedShown {
  stage: SubmitStage
  receipt: string // 控えの id（サブミットしたアンサーシートの id）
  gone: readonly string[] // サブミットで消えたクエスチョンのページの id
  seen: string // 消えたあとに初めて見せたページ（まだなら NOT_SEEN）
}

export const SUBMITTED_SHOWN = kit.definePluginStateOf<SubmittedShown>()({
  id: "submitted-shown",
  scope: "stage",
})

// ステージがページ shown を見せたときの、覚えた物 value の次（"clear" なら消す。同じなら value をそのまま返す）
export function submittedShownNext(value: SubmittedShown, shown: string): SubmittedShown | "clear" {
  if (value.stage === "refused" || value.stage === "recheck") {
    if (value.gone.includes(shown) && value.seen === NOT_SEEN) return { ...value, seen: shown }
    return value.seen === NOT_SEEN || value.seen === shown ? value : "clear"
  }
  if (value.gone.includes(shown)) return value
  if (value.seen === NOT_SEEN) return { ...value, seen: shown }
  return value.seen === shown ? value : "clear"
}

// 断られたあとに、送り直せるか（送り直せないなら、その理由）。シートが消えていて控えがあれば、受け取られていた（答えだけが届かなかった）
export type Resend = "received" | "again" | "not-asked" | "no-workroom" | "recheck"
export function resendOf(
  stage: "refused" | "recheck",
  now: { receipt: boolean; sheet: Pick<AnswerSheet, "state" | "consults"> | typeof NO_RECORD; workroom: boolean },
): Resend {
  if (now.receipt) return "received"
  if (now.sheet === NO_RECORD || !sheetAwaits(now.sheet)) return "not-asked"
  if (!now.workroom) return "no-workroom"
  return stage === "recheck" || !sheetTakesAnswers(now.sheet) ? "recheck" : "again"
}
