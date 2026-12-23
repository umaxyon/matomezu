// プロジェクト情報のブックを作る・名前を直すのと、完了の知らせのフォローステップ。
// プロジェクトが書かれたら、タイプがプロジェクト情報のブックに名乗ったページ（backyardPages）を入れてブックを作り（在れば変えない。名乗ったタイプが無ければ作らない）、
// 名前が変わったらブックの名前を直す（ブックの名前はプロジェクトの名前の写し。消えたら、そのブックは core が完全に消す）。
// チケットのリリースノートが未記入になったら（ticket-complete で完了した）、管理者のワークルームに常駐メッセージで知らせる（書くか記入不要にするかを決めるのが管理者なことと、使うアクションも書く）
import type { BackyardFollow, FollowStepDef } from "../../../plugin-api"
import { NO_RECORD, NO_WORKROOM, pagesOf, REMOVED } from "../../../plugin-api"
import { adminWorkroom, READS_ADMIN, recordIn, withBackyardPages } from "../../base"
import { ticketText } from "../current-work/work"
import { isTrialProject, PROJECT } from "../project"
import { TICKET } from "../ticket"
import { RELEASE_NOTE_WRITE } from "./actions"
import { PROJECT_INFO } from "./project-info"

export const FOLLOW_PROJECT_INFO: FollowStepDef<typeof PROJECT.id> = {
  watches: PROJECT.id,
  writes: [],
  backyards: [PROJECT_INFO.id],
  follow: (change, ctx) => {
    const key = { subject: PROJECT.id, id: change.id }
    // プロジェクトが消えたら、そのブックは core が完全に消す
    if (change.after === REMOVED) return {}
    const backyard: BackyardFollow[] = []
    const book = withBackyardPages({ id: ctx.newId(), title: change.after.name, lineup: [] }, PROJECT_INFO.id, ctx)
    if (!("declined" in book) && pagesOf(book).length > 0)
      backyard.push({ backyard: PROJECT_INFO.id, key, does: "make", book })
    if (change.before !== NO_RECORD && change.before.name !== change.after.name)
      backyard.push({ backyard: PROJECT_INFO.id, key, does: "retitle", title: change.after.name })
    return backyard.length > 0 ? { backyard } : {}
  },
}

export const NOTICE_RELEASE_NOTE: FollowStepDef<typeof TICKET.id> = {
  watches: TICKET.id,
  writes: [],
  reads: change => (change.after === REMOVED ? [] : [READS_ADMIN, { subject: PROJECT.id, id: change.after.project }]),
  follow: (change, ctx) => {
    const { before, after } = change
    if (after === REMOVED || after.releaseNote?.state !== "pending") return {}
    if (before !== NO_RECORD && before.releaseNote !== undefined) return {}
    const admin = adminWorkroom(ctx)
    if (admin === NO_WORKROOM) return {}
    const project = recordIn(ctx, PROJECT, after.project)
    if (isTrialProject(project)) return {}
    const text = `${ticketText(after, project)} was completed; its line of the release notes is not written yet. As the administrator, you decide it: perform ${RELEASE_NOTE_WRITE.id} with releaseNote { state: "written", text } (text: one short line, in the language of the project, of what changed for the user), or { state: "skipped" } when the ticket changed nothing the user sees.`
    return { hostMessages: [{ workroom: admin, text }] }
  },
}
