// 管理者の印を書くアクション（利用者だけ）と、ワーカーを受け入れるとき入れたワークルームを管理者にするかの見分け
import { z } from "zod"
import type { ActionContext } from "../../../core/def/action"
import { idRef } from "../../../core/id-ref"
import { kit } from "../kit"
import { ADMIN_MARK, ADMIN_MARK_ID, ADMIN_SUCCESSOR } from "./admin-mark"
import { WORKROOM } from "./workroom"

// ワーカーを受け入れるとき、入れたワークルームを管理者にするか: 印が無いか、後任待ちか、このトランザクションで消すワークルーム gone を指すとき。
// 利用者が選んだ none は残す。ctx は READS_ADMIN を読んだアクションの文脈
export function lacksAdmin(ctx: Pick<ActionContext, "records">, gone: string | undefined): boolean {
  const marks = Object.values(ctx.records?.[ADMIN_MARK.id] ?? {}).flatMap(mark => {
    const read = ADMIN_MARK.record.safeParse(mark)
    return read.success ? [read.data.workroom] : []
  })
  if (marks.length === 0) return true
  return marks.every(w => w === ADMIN_SUCCESSOR || w === gone)
}

export const ADMIN_SET = kit.defineAction({
  id: "admin-set",
  aiDescription:
    "Set the administrator's mark to a workroom (its id) or to none (only the user). Without on it makes the mark.",
  title: "Set the administrator",
  target: ADMIN_MARK.id,
  reads: args => (args.workroom === "none" ? [] : [{ subject: WORKROOM.id, id: args.workroom }]),
  userOnly: true,
  args: z.strictObject({ workroom: idRef(z.string().min(1)) }),
  run: (_now, args, ctx) => {
    if (args.workroom !== "none" && ctx.records?.[WORKROOM.id]?.[args.workroom] === undefined)
      return { declined: "the workroom is not there" }
    return { next: { id: ADMIN_MARK_ID, workroom: args.workroom, by: "user" }, result: {} }
  },
})
