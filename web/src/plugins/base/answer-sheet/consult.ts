// 問いの相談: 利用者が、答えている途中のクエスチョンのページに、問うたワークルーム宛ての伝言かマークを付けたら、同じ書き込みでそのシートに相談を足す
// （AI が付けた物は相談にしない。同じ伝言を送り直したら、まだ答えていない相談なら写しを替えて「読んでいない」に戻し、答えた後なら新しい相談を足す）（送ったアノテーションを見るフォローステップ）。
// 相談の伝言・マークが待たなくなったら（待たなくなったアノテーションを見るフォローステップ）: 読まれたなら「読んだ」にし、問うた AI が読んだのなら答え方を知らせる。
// 利用者が、AI が読む前に消した（送り先を変えたのも）なら、その相談を外す（読んだ後に消えても変えない。問うた AI が読まずに消したなら「読んだ」にする。答えていない相談のマークを問うた AI が消すのは、認可ステップ consult-mark が断る）。答えるのは answer-sheet-consult-answer、利用者がやめるのは answer-sheet-consult-stop（index.ts）

import { z } from "zod"
import { isAI, isUser, workroomOfActor } from "../../../core/actor"
import type { RecordRead } from "../../../core/def/action"
import type { AnnotatedOn, AwaitingEndedFollowStepDef, SentFollowStepDef } from "../../../core/def/follow-step"
import { idInText } from "../../../core/id-in-text"
import { recipientOf } from "../../../core/mediator"
import { REMOVED } from "../../../core/records"
import { kit } from "../kit"
import { MARK } from "../mark"
import { NOTE } from "../note"
import { ANSWER_SHEET, type AnswerSheet, consultStage, type SheetConsult, sheetAwaits } from "./sheet"

// 相談になるアノテーションの種類（伝言とマーク）
const ASKS: readonly string[] = [NOTE.id, MARK.id]

// 伝言の中身のうち、相談に写す所（マークには無い）
const NoteCopy = z.object({ text: z.string().default(""), images: z.array(z.string()).min(1).optional() })
// 相談の写し: 文と画像（画像が無ければ空）
export interface ConsultCopy {
  text: string
  images: readonly string[]
}

// consultCopyOf の、相談にならないアノテーション（伝言でもマークでもない）の答え
export const NOT_CONSULT_ANNOTATION = "not-consult-annotation"

// 利用者が送ったアノテーション annotation を相談にするときの写し（伝言は読むと消えるため）: 伝言なら文と画像、マークなら空の文と空の画像。
// 相談になるのは伝言とマークだけで、ほかの種類は NOT_CONSULT_ANNOTATION
export function consultCopyOf(annotation: {
  annotation: string
  props: unknown
}): ConsultCopy | typeof NOT_CONSULT_ANNOTATION {
  if (!ASKS.includes(annotation.annotation)) return NOT_CONSULT_ANNOTATION
  const { text, images } = NoteCopy.parse(annotation.props)
  return { text, images: images ?? [] }
}

// 付いているページ on を入れているバインダのシートを読む物
const sheetsOn = (on: AnnotatedOn): readonly RecordRead[] =>
  "page" in on && on.folder !== undefined
    ? [{ subject: ANSWER_SHEET.id, where: [{ key: "binder", eq: on.folder }] }]
    : []

const sheetChange = (record: AnswerSheet) => ({ subject: ANSWER_SHEET.id, id: record.id, record })

// 相談の並び consults のシート sheet（空なら相談を無くす）
function withConsults(sheet: AnswerSheet, consults: readonly SheetConsult[]): AnswerSheet {
  const { consults: _old, ...rest } = sheet
  return consults.length > 0 ? { ...rest, consults: [...consults] } : rest
}

// 問うた AI が読んで相談を「読んだ」にしたときに、その AI に返す文
const seenText = (sheet: string): string =>
  `You read the user's question about answer sheet ${idInText(sheet)}: the user cannot answer it until you answer with ${kit.name("answer-sheet-consult-answer")} (on.record ${idInText(sheet)}), after fixing what was asked if anything.`

export const FOLLOW_CONSULT_ASK: SentFollowStepDef = {
  watches: { sentAnnotations: true },
  writes: [ANSWER_SHEET.id],
  reads: change => sheetsOn(change.on),
  follow: (change, ctx) => {
    const copy = consultCopyOf(change.annotation)
    if (!isUser(change.by) || copy === NOT_CONSULT_ANNOTATION || !("page" in change.on)) return {}
    const page = change.on.page
    const sheets = Object.values(ctx.records[ANSWER_SHEET.id] ?? {}) as AnswerSheet[]
    const asked = sheets.filter(s => sheetAwaits(s) && s.workroom === change.workroom)
    const note = change.annotation.id
    const { text, images } = copy
    const consult: SheetConsult = {
      page,
      note,
      text,
      ...(images.length > 0 ? { images: [...images] } : {}),
      state: "asking",
    }
    return {
      records: asked.map(s => {
        const consults = s.consults ?? []
        const open = consults.findIndex(c => c.note === note && (c.state === "asking" || c.state === "seen"))
        const next =
          open < 0 ? [...consults, consult] : consults.map((c, i) => (i === open ? { ...consult, page: c.page } : c))
        return sheetChange(withConsults(s, next))
      }),
    }
  },
}

export const FOLLOW_CONSULT_SEEN: AwaitingEndedFollowStepDef = {
  watches: { awaitingEnded: true },
  writes: [ANSWER_SHEET.id],
  reads: change => sheetsOn(change.on),
  follow: (change, ctx) => {
    const sheets = Object.values(ctx.records[ANSWER_SHEET.id] ?? {}) as AnswerSheet[]
    const note = change.before.id
    // 問うた AI が読まずに消した（答えたい物を消す変え方も。マークの消しは consult-mark が断る）なら、読んだのと同じに扱う
    const byAsker = isAI(change.by) && workroomOfActor(change.by) === change.workroom
    const read = byAsker || (change.after !== REMOVED && recipientOf(ctx.catalog, change.after) === change.workroom)
    const changed = sheets.flatMap(s => {
      if (!sheetAwaits(s) || s.workroom !== change.workroom) return []
      const consults = s.consults ?? []
      if (!consults.some(c => c.note === note && c.state === "asking")) return []
      const next = read
        ? consults.map(c => (c.note === note && c.state === "asking" ? { ...c, state: "seen" as const } : c))
        : consults.filter(c => c.note !== note || c.state !== "asking")
      return [withConsults(s, next)]
    })
    // 知らせるのは、問うた AI が読んで、読んでいない相談が無くなったときだけ（続けて読んでも 1 回）
    const told = byAsker ? changed.filter(s => consultStage(s) === "seen") : []
    return {
      records: changed.map(sheetChange),
      ...(told.length > 0 ? { hostMessages: told.map(s => ({ workroom: s.workroom, text: seenText(s.id) })) } : {}),
    }
  },
}
