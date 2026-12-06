// 送り先の在る事: 伝言とマークは、ワークルームが在る間だけ付けられる（無ければ鳥の道具も使えない）。
// 空室のワークルームしか無くても鳥の道具は使え（スタンドの個別指示のタブで、空室をチケットの担当にするなど）、空室へは伝言もマークも送らない（スタンドが止める）
import { kit } from "../kit"
import { WORKROOM } from "../participant"

// 送り先を選んで付けるアクション
const TELLS: ReadonlySet<string> = new Set([kit.name("note-add"), kit.name("mark-add")])

export const RECIPIENT_PRESENT = kit.definePermission({
  id: "recipient-present",
  title: "A note goes to a workroom",
  aiDescription: "notes and marks are sent to a workroom: while there is no workroom, they cannot be added",
  readsSubjects: () => [WORKROOM.id],
  denies: (q, input) =>
    (q.kind === "page" || q.kind === "record") &&
    TELLS.has(q.action.id) &&
    input.read.find(WORKROOM.id, []).length === 0,
})
