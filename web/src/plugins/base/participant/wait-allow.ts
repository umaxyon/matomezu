// 待つ許しのアクション（wait-allow）: ほかの AI の返事を待つ AI が、利用者に待ち続けてよいと言われたと名乗る。
// ワークルームのレコードに名乗った時刻（waitAllowedAt）を書き、そのあと次のターンが始まるまでは停滞にしない（stall.ts）。
// 作業が替わったら外す（work-change.ts）
import { z } from "zod"
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import { CREATES_NOTHING } from "../../../core/def/permission-scope"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { readerIn } from "../utils/record-readers"
import { WORKROOM, workroomIn } from "./workroom"

export const WAIT_ALLOW = kit.defineAction({
  id: "wait-allow",
  aiDescription:
    "Tell matomezu that the user allowed you to keep waiting for another AI's reply in your current work. Until your next turn starts (such as when the reply comes), matomezu does not count you as stalled, however long you wait. Perform it only after the user told you to wait. Refused when your workroom has no current work.",
  title: "Wait with the user's leave",
  target: "library",
  permissionScope: () => ({ books: [], creates: CREATES_NOTHING }),
  writes: [WORKROOM.id],
  readsSubjects: () => [WORKROOM.id],
  args: z.strictObject({}),
  run: (library, _args, ctx) => {
    const room = workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM)
      return { declined: "you are not in a workroom: only an AI in a workroom waits with leave" }
    const record = workroomIn(readerIn(ctx), room)
    if (record === NO_RECORD || !record.work) return { declined: "your workroom has no current work" }
    return {
      next: library,
      result: {},
      others: [{ subject: WORKROOM.id, id: room, record: { ...record, waitAllowedAt: ctx.now } }],
    }
  },
})
