// 管理者の印: どのワークルームが管理者か（全体に 1 件。id は "admin"）と、それを読む物
import { z } from "zod"
import { type Actor, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import type { ActionContext, RecordRead } from "../../../core/def/action"
import type { RecordReader } from "../../../core/record-source"
import { kit } from "../kit"
import { ADMIN_SUCCESSOR, adminRoomOf, pointsAtWorkroom } from "./rows"
import { WORKROOM } from "./workroom"

export { ADMIN_SUCCESSOR }

// 管理者の印のレコードの id（全体に 1 件）
export const ADMIN_MARK_ID = "admin"

export const ADMIN_MARK = kit.defineSubject({
  id: "admin-mark",
  shownToVisitors: true,
  title: "adminMark",
  aiDescription:
    "The administrator's mark: which workroom is the administrator (the id; none: the user chose to have no administrator; successor: the administrator's workroom was removed, and the next workroom accepted becomes the administrator). There is one, with the id admin.",
  // id は "admin"（admin-set が作る）。by は、利用者が王冠で選んだか（user）、受け入れか練習用の AI を作ったときに自動で付いたか（auto）。無い物は auto と同じに扱う
  record: z.strictObject({
    id: z.string().min(1),
    workroom: z.string().min(1),
    by: z.enum(["user", "auto"]).optional(),
  }),
  refers: a => (pointsAtWorkroom(a.workroom) ? [{ subject: WORKROOM.id, id: a.workroom }] : []),
  // 指していたワークルームが消えたら後任待ちにする（後任待ちは利用者が選んだ物でないので by は外す）
  boundRecords: [
    {
      subject: WORKROOM.id,
      reads: () => ({ id: ADMIN_MARK_ID }),
      without: (mark, gone) => {
        if (mark.workroom !== gone) return mark
        const { by: _by, ...rest } = mark
        return { ...rest, workroom: ADMIN_SUCCESSOR }
      },
    },
  ],
})

// ワークルーム workroom に自動で付ける管理者の印（管理者がいないときに、参加者を入れるアクションが others に足す）
export const autoAdminMark = (workroom: string) => ({
  subject: ADMIN_MARK.id,
  id: ADMIN_MARK_ID,
  record: { id: ADMIN_MARK_ID, workroom, by: "auto" as const },
})

// 管理者の印を読むアクションが reads に足す物（印は全体に 1 件）
export const READS_ADMIN: RecordRead = { subject: ADMIN_MARK.id, where: [] }

// 管理者のワークルームの id（印が無い・none・後任待ちなら NO_WORKROOM。決め方は adminRoomOf）。ctx は READS_ADMIN を読んだアクションの文脈
export function adminWorkroom(ctx: Pick<ActionContext, "records">): string {
  const mark = Object.values(ctx.records?.[ADMIN_MARK.id] ?? {}).flatMap(m => {
    const read = ADMIN_MARK.record.safeParse(m)
    return read.success ? [read.data] : []
  })[0]
  return adminRoomOf(mark) ?? NO_WORKROOM
}

// 読み口 read（ADMIN_MARK を読める物。認可ステップの input.read など）で、管理者のワークルームの id（決め方は adminWorkroom と同じ。無ければ NO_WORKROOM）
export function adminWorkroomIn(read: RecordReader): string {
  const mark = read.find(ADMIN_MARK.id, []).flatMap(m => {
    const parsed = ADMIN_MARK.record.safeParse(m)
    return parsed.success ? [parsed.data] : []
  })[0]
  return adminRoomOf(mark) ?? NO_WORKROOM
}

// actor が、管理者のワークルーム（adminWorkroom）に入っている AI か。ctx は READS_ADMIN を読んだアクションの文脈
export function isAdminActor(actor: Actor, ctx: Pick<ActionContext, "records">): boolean {
  const id = workroomOfActor(actor)
  return id !== NO_WORKROOM && adminWorkroom(ctx) === id
}

// アクター actor が管理者のワークルームの AI か（読み口 read は adminWorkroomIn と同じ物。管理者がいなければ、どの AI も違う）
export function isAdminActorIn(actor: Actor, read: RecordReader): boolean {
  const id = workroomOfActor(actor)
  return id !== NO_WORKROOM && adminWorkroomIn(read) === id
}

// 読み口 read（ADMIN_MARK を読める物）で、ワークルーム workroom が、利用者が王冠で選んだ管理者のワークルームか（受け入れで自動に付いた印は数えない。
// 選んだ物だけが、同じホストの AI 間メッセージに利用者の頼みの印を付けるため）
export function isChosenAdminWorkroomIn(read: RecordReader, workroom: string): boolean {
  return read.find(ADMIN_MARK.id, []).some(m => {
    const mark = ADMIN_MARK.record.safeParse(m)
    return mark.success && mark.data.workroom === workroom && mark.data.by === "user"
  })
}
