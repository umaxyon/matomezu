// プロジェクト情報のブックの片付けと名前と、完了の知らせのフォローステップ。
// プロジェクトが消えたらそのブックを完全に消し、名前が変わったらブックの名前を直す（ブックの名前はプロジェクトの名前の写し）。
// チケットのリリースノートが未記入になったら（ticket-complete で完了した）、管理者のワークルームに常駐メッセージで知らせる
import type { FollowStepDef } from "../../../plugin-api"
import { NO_WORKROOM } from "../../../plugin-api"
import { adminWorkroom, READS_ADMIN, READS_WORKROOM_KEYS } from "../../base"
import { ticketText } from "../current-work/work"
import { PROJECT, type Project } from "../project"
import { TICKET } from "../ticket"
import { PROJECT_INFO } from "./project-info"

export const FOLLOW_PROJECT_INFO: FollowStepDef<typeof PROJECT.id> = {
  watches: PROJECT.id,
  writes: [],
  backyards: [PROJECT_INFO.id],
  follow: change => {
    const key = { subject: PROJECT.id, id: change.id }
    if (change.after === "removed") return { backyard: [{ backyard: PROJECT_INFO.id, key, does: "purge" }] }
    if (change.before !== "none" && change.before.name === change.after.name) return {}
    return { backyard: [{ backyard: PROJECT_INFO.id, key, does: "retitle", title: change.after.name }] }
  },
}

export const NOTICE_RELEASE_NOTE: FollowStepDef<typeof TICKET.id> = {
  watches: TICKET.id,
  writes: [],
  reads: change =>
    change.after === "removed"
      ? []
      : [READS_ADMIN, READS_WORKROOM_KEYS, { subject: PROJECT.id, id: change.after.project }],
  follow: (change, ctx) => {
    const { before, after } = change
    if (after === "removed" || after.releaseNote?.state !== "pending") return {}
    if (before !== "none" && before.releaseNote !== undefined) return {}
    const admin = adminWorkroom(ctx)
    if (admin === NO_WORKROOM) return {}
    const project = ctx.record(PROJECT.id, after.project) as Project | "none"
    const text = `${ticketText(after, project === "none" ? undefined : project)} was completed; its line of the release notes is not written yet.`
    return { hostMessages: [{ workroom: admin, text }] }
  },
}
