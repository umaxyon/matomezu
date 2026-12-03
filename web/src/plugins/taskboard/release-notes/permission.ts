// 認可ステップ release-note-writers: リリースノートを書けるのは、利用者と管理者のワークルームの AI だけ（ほかの AI は読むだけ）。
// 止めるのは、プロジェクト情報のブックとその中のページを変える事と、チケットのリリースノートの行を書く・直す・記入不要にする・未記入に戻す事。
// 完了で未記入になる事と、完了のレーンから出して外れる事は止めない（ticket-complete・ticket-update は誰でも行える）。アノテーションはブックの中身ではないので止めない
import { isUser, type PermissionInput, workroomOfActor } from "../../../plugin-api"

import { adminWorkroomIn, READS_ADMIN, READS_WORKROOM_KEYS } from "../../base"
import { kit } from "../kit"
import { TICKET } from "../ticket"
import { PROJECT_INFO } from "./project-info"

type Actor = Parameters<typeof isUser>[0]

const writer = (actor: Actor, input: PermissionInput): boolean =>
  isUser(actor) || workroomOfActor(actor) === adminWorkroomIn(input.read)

const inProjectInfo = (entry: { backyard: string } | undefined) => entry?.backyard === PROJECT_INFO.id

// チケットの前 before から後 after への変わりが、リリースノートの行を書く・直す・記入不要にする・未記入に戻す事か
function writesNote(before: unknown, after: unknown): boolean {
  const noteOf = (r: unknown) =>
    typeof r === "object" && r !== null
      ? (r as { releaseNote?: { state: string; text?: string } }).releaseNote
      : undefined
  const [b, a] = [noteOf(before), noteOf(after)]
  if (a === undefined || JSON.stringify(a) === JSON.stringify(b)) return false
  return !(a.state === "pending" && b === undefined)
}

export const RELEASE_NOTE_WRITERS = kit.definePermission({
  id: "release-note-writers",
  title: "Release note writers",
  aiDescription:
    "only the user and the administrator's workroom write the release notes (a ticket's line and the books of the project info folder); you can read them",
  readsSubjects: () => [READS_ADMIN.subject, READS_WORKROOM_KEYS.subject],
  denies: (q, input) =>
    (q.kind === "page" || q.kind === "folder") &&
    q.action.target !== "annotations" &&
    inProjectInfo(q.backyardEntry) &&
    !writer(q.actor, input),
  keeps: (c, input) => {
    if (c.kind === "page" || c.kind === "folder")
      return (
        c.action.target === "annotations" ||
        !(inProjectInfo(c.backyardEntry.before) || inProjectInfo(c.backyardEntry.after)) ||
        writer(c.actor, input)
      )
    if (c.kind === "record" && c.subject === TICKET.id) return !writesNote(c.before, c.after) || writer(c.actor, input)
    return true
  },
})
