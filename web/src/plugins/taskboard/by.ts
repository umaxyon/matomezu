// 書いた者（チケットを作った者・履歴の行を書いた者）: アクターをそのまま写した形。AI は入っているワークルームの、その時の名前・鳥・配色の写しを持つ
// （ワークルームを消しても、行の鳥が描ける）。鳥と配色は base の列挙（鳥の種類・配色）の値の id で、タスクボードは意味を知らず、そのまま持つ

import { z } from "zod"
import type { SubjectId } from "../../plugin-api"
import {
  type ActionContext,
  type Actor,
  isAI,
  isUser,
  NO_RECORD,
  NO_WORKROOM,
  parsedRecord,
  type RecordOf,
  type RecordRead,
  workroomOfActor,
} from "../../plugin-api"
import { BIRD_KIND, BIRD_PALETTE, birdCopyNow, enumRef, WORKROOM } from "../base"

export const WORKROOM_SUBJECT = "@matomezu/base:workroom" satisfies SubjectId

export const BY = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("user") }),
  z.strictObject({
    kind: z.literal("ai"),
    workroom: z.strictObject({
      id: z.string().min(1),
      name: z.string(),
      bird: enumRef(BIRD_KIND.id),
      palette: enumRef(BIRD_PALETTE.id).optional(),
    }),
  }),
])
export type By = z.output<typeof BY>

// アクションが読んだ物（reads が答えたレコードと索引キー、宛先のレコードが指す先を読む record）
export type Records = Pick<ActionContext, "records" | "keys" | "record">

// アクションが読んだ、種類 kind の id のレコード（reads が id で答えた物か、宛先のレコードが指す先。無いか、定義の record に合わなければ NO_RECORD）。
// アクションの中だけで使う: 後読みフィールドまである型で返し、窓が持っていなければ、読んだ時に needs-rows になる
export const readRecord = <R extends z.ZodType>(ctx: Records, kind: { id: string; record: R }, id: string) =>
  parsedRecord(kind, ctx.records?.[kind.id]?.[id] ?? ctx.record?.(kind.id, id))

const workroomOf = (ctx: Records, id: string) => readRecord(ctx, WORKROOM, id)

// 書いた者を写す（byOf）アクションが読む物: アクターが入っているワークルーム
export const readsBy = (actor: Actor): RecordRead[] => {
  const id = workroomOfActor(actor)
  return id === NO_WORKROOM ? [] : [{ subject: WORKROOM_SUBJECT, id }]
}

// ワークルームの候補（id と名前）: 読んだ全部のワークルームの索引キー（base の READS_WORKROOM_KEYS）から。作った順
export const workroomsOf = (ctx: Records): { id: string; name: string }[] =>
  Object.entries(ctx.keys?.[WORKROOM_SUBJECT] ?? {})
    .map(([id, keys]) => ({ id, name: String(keys.name ?? ""), createdAt: String(keys.createdAt ?? "") }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map(w => ({ id: w.id, name: w.name }))

// アクターを写す。入っているワークルームを確かめられない AI と、ペアリングしたホストは null（参加が確定していない AI は、参加を頼む役のほかのアクションを断られるので来ない）
export function byOf(actor: Actor, ctx: Records): By | null {
  if (isUser(actor)) return { kind: "user" }
  if (!isAI(actor)) return null
  const id = workroomOfActor(actor)
  if (id === NO_WORKROOM) return null
  const room = workroomOf(ctx, id)
  return room === NO_RECORD ? null : byRoom(room)
}

// ワークルーム room の AI を書いた者として写した物（そのときの名前・鳥・配色）
export const byRoom = (room: RecordOf<typeof WORKROOM_SUBJECT>): By => ({
  kind: "ai",
  workroom: { id: room.id, name: room.name, bird: room.bird, ...(room.palette ? { palette: room.palette } : {}) },
})

// 版 1 の書いた者を持つレコードを版 2 にする: 項目 key の書いた者の、ワークルームの写しの鳥と配色を、頭の無い名前（inko・forest）から値の id にする
// （チケット・ストーリー・履歴の行の migrate が使う。ワークルームの版 1・2 の移し替えと同じ。形の違う物はそのまま）
export const migrateByIn =
  (key: string) =>
  (record: unknown): unknown => {
    if (typeof record !== "object" || record === null) return record
    const by = (record as Record<string, unknown>)[key]
    if (typeof by !== "object" || by === null || !("workroom" in by)) return record
    return { ...record, [key]: { ...by, workroom: birdCopyNow(by.workroom) } }
  }
