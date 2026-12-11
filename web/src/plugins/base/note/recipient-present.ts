// 送り先の在る事: 伝言とマークは、ワークルームが在る間だけ付けられる（無ければ鳥の道具も使えない）。
// 送り先を持つアノテーション（ほかのプラグインの種類の物も）を足す・送り直す・送り先を変えるときは、送り先が無いワークルームか空室なら止める（keepsRecipient）。
// 空室のワークルームしか無くても鳥の道具は使え（スタンドの個別指示のタブで、空室をチケットの担当にするなど）、スタンドは空室へ送るボタンを押せなくする

import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { PARTICIPANT, WORKROOM } from "../participant"
import { workroomIn } from "../participant/workroom"

// 送り先を選んで付けるアクション
const TELLS: ReadonlySet<string> = new Set([kit.name("note-add"), kit.name("mark-add")])

export const RECIPIENT_PRESENT = kit.definePermission({
  id: "recipient-present",
  title: "A note goes to a workroom",
  aiDescription:
    "notes and marks are sent to a workroom an AI has joined: while there is no workroom they cannot be added, and they are refused when the workroom it is sent to is not there or no AI has joined it",
  readsSubjects: () => [WORKROOM.id, PARTICIPANT.id],
  denies: (q, input) =>
    (q.kind === "page" || q.kind === "record") &&
    TELLS.has(q.action.id) &&
    input.read.find(WORKROOM.id, []).length === 0,
  keepsRecipient: (c, input) =>
    workroomIn(input.readAfter, c.workroom) !== NO_RECORD &&
    input.readAfter.find(PARTICIPANT.id, [
      { key: "workroom", eq: c.workroom },
      { key: "state", eq: "joined" },
    ]).length > 0,
})
