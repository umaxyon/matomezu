// 問いの直しの頼み: 利用者が、答えている途中のクエスチョンのページに、問うたワークルーム宛ての伝言かマークを付けたら、同じ書き込みでそのシートを「頼んでいる」（asked）にし、
// その伝言・マークの id を覚える（AI が付けた物は頼みにしない。「読んだ」（seen）の間に付けても asked に戻す）（送ったアノテーションを見るフォローステップ）。
// 覚えた頼みが待たなくなったら（待たなくなったアノテーションを見るフォローステップ）: 読まれたなら「読んだ」にし、AI が読む前に全部消えた（送り先を変えたのも）なら頼みを無くす。
// 「読んだ」の間に消えても変えない（読んだら消す伝言や、AI が話し終えて消すマークで、直している途中に下りないように）。ほかに無くすのは answer-sheet-fixed（index.ts）
import { isUser } from "../../../core/actor"
import type { RecordRead } from "../../../core/def/action"
import type { AwaitingEndedFollowStepDef, SentFollowStepDef } from "../../../core/def/follow-step"
import { recipientOf } from "../../../core/mediator"
import { ANSWER_SHEET, type AnswerSheet, sheetAwaits } from "./sheet"

// 付いているページ on を入れているバインダのシートを読む物
const sheetsOn = (
  on: { page: string; folder?: string } | { subject: string; record: string },
): readonly RecordRead[] =>
  "page" in on && on.folder !== undefined
    ? [{ subject: ANSWER_SHEET.id, where: [{ key: "binder", eq: on.folder }] }]
    : []

const sheetChange = (record: AnswerSheet) => ({ subject: ANSWER_SHEET.id, id: record.id, record })

export const FOLLOW_FIX_REQUEST: SentFollowStepDef = {
  watches: { sentAnnotations: true },
  writes: [ANSWER_SHEET.id],
  reads: change => sheetsOn(change.on),
  follow: (change, ctx) => {
    if (!isUser(change.by)) return {}
    const sheets = Object.values(ctx.records[ANSWER_SHEET.id] ?? {}) as AnswerSheet[]
    const asked = sheets.filter(s => sheetAwaits(s) && s.workroom === change.workroom)
    const id = change.annotation.id
    return {
      records: asked.flatMap(s => {
        const awaiting = s.fixRequest?.stage === "asked" ? s.fixRequest.awaiting : []
        return awaiting.includes(id)
          ? []
          : [sheetChange({ ...s, fixRequest: { stage: "asked", awaiting: [...awaiting, id] } })]
      }),
    }
  },
}

export const FOLLOW_FIX_SEEN: AwaitingEndedFollowStepDef = {
  watches: { awaitingEnded: true },
  writes: [ANSWER_SHEET.id],
  reads: change => sheetsOn(change.on),
  follow: (change, ctx) => {
    const sheets = Object.values(ctx.records[ANSWER_SHEET.id] ?? {}) as AnswerSheet[]
    const id = change.before.id
    const read = change.after !== "removed" && recipientOf(ctx.catalog, change.after) === change.workroom
    return {
      records: sheets.flatMap(s => {
        const request = s.fixRequest
        if (!sheetAwaits(s) || s.workroom !== change.workroom || request?.stage !== "asked") return []
        if (!request.awaiting.includes(id)) return []
        if (read) return [sheetChange({ ...s, fixRequest: { stage: "seen" } })]
        const awaiting = request.awaiting.filter(a => a !== id)
        if (awaiting.length > 0) return [sheetChange({ ...s, fixRequest: { stage: "asked", awaiting } })]
        const { fixRequest: _gone, ...rest } = s
        return [sheetChange(rest)]
      }),
    }
  },
}
