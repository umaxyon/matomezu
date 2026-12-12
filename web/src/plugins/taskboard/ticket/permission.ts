// 閉じたプロジェクトを守る認可ステップ: チケット・ストーリーを足させず、プロジェクトは開け直すほかは直させない。守るのは、行った後の実際のレコード（アクションの引数ではなく）。
// 閉じたプロジェクトのチケット・ストーリーを直す・消すことは止めない（止めるのは新しく足すときだけ）

import { NO_RECORD } from "../../../plugin-api"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { PROJECT_REMOVE, PROJECT_REOPEN } from "../project/actions"
import { STORY } from "../story"
import { TICKET } from "./ticket"

// 閉じたプロジェクトに新しく足させない種類（プロジェクトを指す先の先頭に持つ物）
const IN_PROJECT: readonly string[] = [TICKET.id, STORY.id]

// レコード record（none・removed のこともある）が、閉じたプロジェクトか
const closed = (record: unknown) =>
  typeof record === "object" && record !== null && (record as { closed?: unknown }).closed === true

export const CLOSED_PROJECT = kit.definePermission({
  id: "closed-project",
  title: "closedProject",
  aiDescription:
    "the project is closed; no ticket or story can be added to it and the project cannot be changed until it is reopened (project-reopen)",
  // 行う前: 閉じたプロジェクトを、開け直す・消すほかで変えようとしている
  denies: q =>
    q.kind === "record" &&
    q.subject === PROJECT.id &&
    q.action.target !== "annotations" &&
    closed(q.record) &&
    q.action.id !== PROJECT_REOPEN.id &&
    q.action.id !== PROJECT_REMOVE.id,
  keeps: c => {
    if (c.kind !== "record") return true
    if (c.subject === PROJECT.id) return !(closed(c.before) && closed(c.after))
    return (
      !IN_PROJECT.includes(c.subject) ||
      c.before !== NO_RECORD ||
      !c.refs.some(r => r.subject === PROJECT.id && closed(r.record))
    )
  },
})
