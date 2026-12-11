// 依頼アクション: 伝言に添える、利用者が送り先の AI に行ってほしいアクション action と、利用者が決めた引数 args（一部。選ばなかった物は入れず、AI が文から決める）。
// 名指せるのは AI に見せるアクションだけ（userOnly とレシーバーは断る）で、args はそのアクションの引数の形に一部として合う物だけ。確かめるのは note-add の入口 1 か所。
// レコードに新しく書く伝言で利用者が選べる引数は、伝言を付けるレコードの種類が noteRequests で名乗る（base は選ぶ箱を描くだけで、中身を知らない）

import { z } from "zod"
import type { ActionId } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { MessageKey } from "../../../core/i18n/messages"
import type { RecordReader } from "../../../core/record-source"

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // レコード record に新しく書く伝言に添えられる依頼アクションと、それぞれの利用者が選べる引数。read はレコードの読み口で、読めるのは noteRequestsReads に書いた種類だけ
    noteRequests?(record: unknown, read: RecordReader): readonly NoteRequestOffer[]
    // noteRequests が読む種類
    noteRequestsReads?: readonly SubjectId[]
  }
}

// 種類が名乗る、依頼アクション action の、利用者が選べる引数の並び
export interface NoteRequestOffer {
  action: ActionId
  choices: readonly NoteRequestChoice[]
}

// 利用者が選べる引数 arg 1 つ: 見出し label と、選べる値 options。pick が many なら値の並びを渡す。何も選ばなければ（おまかせ）args に入れない
export interface NoteRequestChoice {
  arg: string
  label: MessageKey
  pick: "one" | "many"
  options: readonly NoteRequestOption[]
}

export interface NoteRequestOption {
  label: string | { message: MessageKey }
  value: string
}

export const NoteRequestSchema = z.strictObject({
  action: z.string().min(1).describe("The id of the action"),
  args: z.record(z.string(), z.unknown()).describe("The arguments the user chose (decide the others from the text)"),
})
export type NoteRequest = z.output<typeof NoteRequestSchema>

// 依頼アクション request を添えられないときの断り（添えられれば undefined）
export function noteRequestRefusal(catalog: CoreCatalog, request: NoteRequest): string | undefined {
  const def = catalog.actions.get(request.action as ActionId)
  if (!def) return `no such action: ${request.action}`
  if (def.userOnly || def.receives) return `the AI cannot perform ${request.action}`
  const args = def.args
  if (!(args instanceof z.ZodObject)) return `the arguments of ${request.action} cannot be chosen`
  const parsed = args.partial().safeParse(request.args)
  return parsed.success
    ? undefined
    : `the arguments do not fit ${request.action}: ${parsed.error.issues[0]?.message ?? ""}`
}

// AI に知らせる行の頭に置く、依頼アクションの印（知らせる行は短く切られるので、引数とプラグインの部分は入れない。AI は伝言の request で読む）
export const noteRequestBrief = (request: NoteRequest): string => `[asks ${request.action.split(":").at(-1)}] `
