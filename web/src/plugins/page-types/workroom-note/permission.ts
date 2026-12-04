// 認可ステップ note-writers: ノートの行を書けるのは、そのワークルームの AI と利用者だけ（ほかの AI は読むだけ）。
// 1 冊のブックに、同じ区分のノートのページは 1 枚だけ（写して増やすことも止める）
import { isUser, pagesOf, workroomOfActor } from "../../../plugin-api"
import { kit } from "./kit"
import { NOTE_LINE } from "./line"
import { noteKindOf } from "./note"

type Actor = Parameters<typeof isUser>[0]

// 行 record（作る前・消した後なら行でない値）を、行う者 actor が書けるか
function writes(actor: Actor, record: unknown): boolean {
  const line = NOTE_LINE.record.safeParse(record)
  return !line.success || isUser(actor) || workroomOfActor(actor) === line.data.workroom
}

// ページ pages に、同じ区分のノートのページが 2 枚以上あるか
function doubled(pages: readonly Readonly<Record<string, unknown>>[]): boolean {
  const kinds = pages.flatMap(p => {
    const kind = noteKindOf(p)
    return kind ? [kind] : []
  })
  return new Set(kinds).size < kinds.length
}

export const NOTE_WRITERS = kit.definePermission({
  id: "note-writers",
  title: "Workroom note writers",
  aiDescription:
    "only the workroom's own AI and the user write the lines of a workroom's workroom note and operations note (you can read them), and a book has one page of each",
  denies: () => false,
  keeps: (c, _input) => {
    if (c.kind === "record" && c.subject === NOTE_LINE.id) return writes(c.actor, c.before) && writes(c.actor, c.after)
    if (c.kind === "folder" && c.after !== undefined)
      return !doubled(pagesOf(c.after) as readonly Readonly<Record<string, unknown>>[])
    return true
  },
})
