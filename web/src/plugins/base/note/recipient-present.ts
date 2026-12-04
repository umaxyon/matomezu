// 送り先の居る事: 伝言とマークは、参加中の AI（空室でないワークルーム）がいる間だけ付けられる（いなければ鳥の道具も使えない）
import { kit } from "../kit"
import { PARTICIPANT } from "../participant"

// 送り先を選んで付けるアクション
const TELLS: ReadonlySet<string> = new Set([kit.name("note-add"), kit.name("mark-add")])

export const RECIPIENT_PRESENT = kit.definePermission({
  id: "recipient-present",
  title: "A note goes to an AI in a workroom",
  aiDescription: "notes and marks are sent to an AI in a workroom: while no AI is in a workroom, they cannot be added",
  readsSubjects: () => [PARTICIPANT.id],
  denies: (q, input) =>
    (q.kind === "page" || q.kind === "record") &&
    TELLS.has(q.action.id) &&
    input.read.find(PARTICIPANT.id, [{ key: "state", eq: "joined" }]).length === 0,
})
