// 問いの直しの頼み: 利用者が、答えている途中のクエスチョンのページに、問うたワークルーム宛ての伝言かマークを付けたら、同じ書き込みでそのシートに fixRequested を立てる
// （AI が付けた物では立てない）
// （送ったアノテーションを見るフォローステップ）。下ろすのは answer-sheet-fixed（index.ts）
import { isUser } from "../../../core/actor"
import type { RecordRead } from "../../../core/def/action"
import type { SentFollowStepDef } from "../../../core/def/follow-step"
import { ANSWER_SHEET, type AnswerSheet, sheetAwaits } from "./sheet"

export const FOLLOW_FIX_REQUEST: SentFollowStepDef = {
  watches: { sentAnnotations: true },
  writes: [ANSWER_SHEET.id],
  reads: change =>
    "page" in change.on && change.on.folder !== undefined
      ? ([{ subject: ANSWER_SHEET.id, where: [{ key: "binder", eq: change.on.folder }] }] as readonly RecordRead[])
      : [],
  follow: (change, ctx) => {
    if (!isUser(change.by)) return {}
    const sheets = Object.values(ctx.records[ANSWER_SHEET.id] ?? {}) as AnswerSheet[]
    const asked = sheets.filter(s => sheetAwaits(s) && s.workroom === change.workroom && !s.fixRequested)
    return {
      records: asked.map(s => ({
        subject: ANSWER_SHEET.id,
        id: s.id,
        record: { ...s, fixRequested: true as const },
      })),
    }
  },
}
