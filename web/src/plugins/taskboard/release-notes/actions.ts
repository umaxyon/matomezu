// リリースノートの行を書く release-note-write: ticket-complete で完了したチケット（releaseNote を持つ物）に、リリースノートの 1 行を書く（空なら未記入に戻す）。
// そのプロジェクトのプロジェクト情報のブックと、その中のリリースノートのページが無ければ、同じ書き込みで作る。書けるのは利用者と管理者の AI（認可ステップ release-note-writers）
import { z } from "zod"
import { pagesOf } from "../../../plugin-api"
import { CANNOT_WRITE, pageAddedTo, withBackyardBook } from "../../base"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { sayIn } from "../project/template"
import { RELEASE_NOTE_MAX, TICKET } from "../ticket"
import { PROJECT_INFO, RELEASE_NOTES_TYPE } from "./project-info"

export const RELEASE_NOTE_WRITE = kit.defineAction({
  id: "release-note-write",
  title: "write release note",
  aiDescription: `Write the line of the release notes for the ticket named by ticket (its id): text is one short line, in the language of the project, of what the ticket made possible or changed for the user (not how; no ticket number). Empty text makes it pending again. Only a ticket completed with ticket-complete has a line (its releaseNote); list the ones not written yet with read_records ticket where releaseNote pending. The line shows on the release notes page of the project's book in the project info folder, under the date the ticket was completed and its story; the book and the page are made with the first line. Only the user and the administrator's workroom write the release notes. Returns the book's id.`,
  target: "library",
  permissionScope: "unknown",
  readsSubjects: () => [TICKET.id, PROJECT.id],
  writes: [TICKET.id],
  args: z.strictObject({
    ticket: z.string().min(1),
    text: z.string().trim().max(RELEASE_NOTE_MAX),
  }),
  run: (library, args, ctx) => {
    const ticket = TICKET.record.safeParse(ctx.record?.(TICKET.id, args.ticket))
    if (!ticket.success) return { declined: `no such ticket: ${args.ticket}` }
    if (ticket.data.releaseNote === undefined)
      return {
        declined:
          "the ticket has no line of the release notes: only a ticket completed with ticket-complete (and still in the done lane) has one",
      }
    const project = PROJECT.record.safeParse(ctx.record?.(PROJECT.id, ticket.data.project))
    if (!project.success) return { declined: "the project of the ticket is not there" }
    const say = sayIn(ctx.catalog.messages, ctx.lang)
    const done = withBackyardBook(
      library,
      PROJECT_INFO.id,
      { subject: PROJECT.id, id: project.data.id },
      project.data.name,
      ctx,
      book => {
        if (pagesOf(book).some(p => p.type === RELEASE_NOTES_TYPE)) return { book, result: {} }
        const made = pageAddedTo(
          ctx.catalog,
          book,
          { type: RELEASE_NOTES_TYPE, title: say(kit.message("Release notes")) },
          ctx,
        )
        return "declined" in made ? made : { book: made.book, result: {} }
      },
    )
    if (done === CANNOT_WRITE) return null
    if ("declined" in done) return done
    const releaseNote =
      args.text === "" ? { state: "pending" as const } : { state: "written" as const, text: args.text }
    return {
      next: done.next,
      others: [{ subject: TICKET.id, id: ticket.data.id, record: { ...ticket.data, releaseNote } }],
      result: { book: done.book },
    }
  },
})
