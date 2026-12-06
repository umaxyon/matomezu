// プロジェクト情報のブックを作る・片付ける・名前を直すのと、完了の知らせのフォローステップ。
// プロジェクトが書かれたら、タイプがプロジェクト情報のブックに名乗ったページ（backyardPages）を入れてブックを作り（在れば変えない。名乗ったタイプが無ければ作らない）、
// 消えたらそのブックを完全に消し、名前が変わったらブックの名前を直す（ブックの名前はプロジェクトの名前の写し）。
// チケットのリリースノートが未記入になったら（ticket-complete で完了した）、管理者のワークルームに常駐メッセージで知らせる
import type { BackyardFollow, FollowStepDef } from "../../../plugin-api"
import { NO_WORKROOM, pagesOf } from "../../../plugin-api"
import { adminWorkroom, READS_ADMIN, READS_WORKROOM_KEYS, withBackyardPages } from "../../base"
import { ticketText } from "../current-work/work"
import { PROJECT, type Project } from "../project"
import { TICKET } from "../ticket"
import { PROJECT_INFO } from "./project-info"

export const FOLLOW_PROJECT_INFO: FollowStepDef<typeof PROJECT.id> = {
  watches: PROJECT.id,
  writes: [],
  backyards: [PROJECT_INFO.id],
  follow: (change, ctx) => {
    const key = { subject: PROJECT.id, id: change.id }
    if (change.after === "removed") return { backyard: [{ backyard: PROJECT_INFO.id, key, does: "purge" }] }
    const backyard: BackyardFollow[] = []
    const book = withBackyardPages({ id: ctx.newId(), title: change.after.name, lineup: [] }, PROJECT_INFO.id, ctx)
    if (!("declined" in book) && pagesOf(book).length > 0)
      backyard.push({ backyard: PROJECT_INFO.id, key, does: "make", book })
    if (change.before !== "none" && change.before.name !== change.after.name)
      backyard.push({ backyard: PROJECT_INFO.id, key, does: "retitle", title: change.after.name })
    return backyard.length > 0 ? { backyard } : {}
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
