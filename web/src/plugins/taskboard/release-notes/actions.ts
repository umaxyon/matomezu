// リリースノートの行を書く release-note-write: ticket-complete で完了したチケット（releaseNote を持つ物）の、リリースノートの行の状態（未記入・記入済み・記入不要）を変える。
// 記入済みにするとき、そのプロジェクトのプロジェクト情報のブックと、その中のリリースノートのページが無ければ、同じ書き込みで作る（ほかの状態では作らない。
// ブックを書くときは、タイプがプロジェクト情報のブックに名乗ったページの欠けた物も足す）。
// 書けるのは利用者と管理者の AI（認可ステップ release-note-writers）
import { z } from "zod"
import { idRef, pagesOf } from "../../../plugin-api"
import { pageAddedTo, withBackyardBook, withBackyardPages } from "../../base"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { sayIn } from "../project/template"
import { RELEASE_NOTE, TICKET } from "../ticket"
import { PROJECT_INFO, RELEASE_NOTES_TYPE } from "./project-info"

// 返す物: 記入済みにしたときだけ、プロジェクト情報のブックの id
type WriteResult = { book?: string }

export const RELEASE_NOTE_WRITE = kit.defineAction({
  id: "release-note-write",
  title: "write release note",
  aiDescription: `Set the line of the release notes for the ticket named by ticket (its id) to releaseNote, in the same shape as the ticket's releaseNote. written: text is one short line, in the language of the project, of what the ticket made possible or changed for the user (not how; no ticket number). skipped: the ticket changed nothing the user sees (such as a ticket closed without being made, moved to another ticket, or only inside), so it has no line. pending: not written yet again. Any state can be set from any other. Only a ticket completed with ticket-complete has a line (its releaseNote); list the ones not decided yet with read_records ticket where releaseNote pending. A written line shows on the release notes page of the project's book in the project info folder, under the date the ticket was completed and its story; the book and the page are made with the first written line. Only the user and the administrator's workroom write the release notes. Returns the book's id when the line is written, and nothing otherwise.`,
  target: "library",
  permissionScope: "unknown",
  readsSubjects: () => [TICKET.id, PROJECT.id],
  writes: [TICKET.id],
  args: z.strictObject({
    ticket: idRef(z.string().min(1)),
    releaseNote: RELEASE_NOTE,
  }),
  run: (library, args, ctx) => {
    const ticket = TICKET.record.safeParse(ctx.record?.(TICKET.id, args.ticket))
    if (!ticket.success) return { declined: `no such ticket: ${args.ticket}` }
    if (ticket.data.releaseNote === undefined)
      return {
        declined:
          "the ticket has no line of the release notes: only a ticket completed with ticket-complete (and still in the done lane) has one",
      }
    const releaseNote = args.releaseNote
    const others = [{ subject: TICKET.id, id: ticket.data.id, record: { ...ticket.data, releaseNote } }]
    const unwritten: WriteResult = {}
    if (releaseNote.state !== "written") return { next: library, others, result: unwritten }
    const project = PROJECT.record.safeParse(ctx.record?.(PROJECT.id, ticket.data.project))
    if (!project.success) return { declined: "the project of the ticket is not there" }
    const say = sayIn(ctx.catalog.messages, ctx.lang)
    const done = withBackyardBook(
      library,
      PROJECT_INFO.id,
      { subject: PROJECT.id, id: project.data.id },
      project.data.name,
      ctx,
      found => {
        const book = withBackyardPages(found, PROJECT_INFO.id, ctx)
        if ("declined" in book) return book
        // 隠しページも在ると数える（隠したページを、もう 1 枚足さない）
        const isNotes = (p: Readonly<Record<string, unknown>>) => p.type === RELEASE_NOTES_TYPE
        if (pagesOf(book).some(isNotes) || ctx.hiddenPageIn?.(book.id, { type: RELEASE_NOTES_TYPE }))
          return { book, result: {} }
        const made = pageAddedTo(
          ctx.catalog,
          book,
          { type: RELEASE_NOTES_TYPE, title: say(kit.message("Release notes")) },
          ctx,
        )
        return "declined" in made ? made : { book: made.book, result: {} }
      },
    )
    if ("declined" in done) return done
    return { next: done.next, others, result: { book: done.book } }
  },
})
