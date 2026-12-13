// ex14: added plugin whose action changes records of another plugin's (ex9's) subject in one transaction.
// The ex9 shelf allows ex14 by writing it in `writableBy`. Of the shelf record, ex14 knows only `stamps` (which it rewrites) and `closed` (whether it is closed).
// When a shelf is closed, seal the stamps of that shelf (a follow step; in the same transaction as the ex9 action, and ex9 does not know ex14).
// Keep a copy of each diagram page's title in a record per page (a follow step that watches books and pages; whichever action changes it, the copy is made in the same transaction)
import { definePlugin, type EntryFollowStepDef, type FollowStepDef, idRef, z } from "matomezu"
import { kit } from "./kit"

// The ex9 shelf subject (another plugin's subject is pointed to by id, not by type)
const SHELF = "ex9:shelf" as never

export const STAMP = kit.defineSubject({
  id: "stamp",
  title: "stamp",
  aiDescription: "A stamp on a shelf of ex9: the shelf's id and a mark.",
  record: z.strictObject({
    id: z.string().min(1),
    shelf: z.string().min(1),
    mark: z.string().min(1).max(20),
    sealed: z.literal(true).optional(), // the shelf was closed
  }),
  keys: { shelf: { type: "text", of: s => s.shelf } },
})

// Stamp a shelf: create one stamp and, in the same transaction, add 1 to `stamps` of the ex9 shelf (neither changes without the other)
export const STAMP_ADD = kit.defineAction({
  id: "stamp-add",
  title: "add stamp",
  aiDescription:
    "Put a stamp (the mark) on the shelf of ex9 (its id): the shelf's stamps go up by one. Returns the stamp's id.",
  target: STAMP.id,
  writes: [SHELF],
  reads: args => [{ subject: SHELF, id: args.shelf }],
  args: z.strictObject({ shelf: idRef(z.string().min(1)), mark: z.string().trim().min(1).max(20) }), // shelf takes an id (an AI may send its first 8 characters)
  run: (now, args, ctx) => {
    if (now !== "none") return { declined: "this puts a new stamp: leave on out" }
    const shelf = ctx.records?.[SHELF]?.[args.shelf] as { id: string; stamps?: number } | undefined
    if (!shelf) return { declined: "the shelf is not there" }
    const id = ctx.newId()
    return {
      next: { id, shelf: shelf.id, mark: args.mark },
      // The ex9 shelf type is not among ex14's types, so the record to change is left untyped
      others: [{ subject: SHELF, id: shelf.id, record: { ...shelf, stamps: (shelf.stamps ?? 0) + 1 } }] as never,
      result: { stamp: id },
    }
  },
})

// Whether the shelf was closed (the ex9 shelf type is not among ex14's types, so only closed is read)
const closedNow = (before: unknown, after: unknown): boolean =>
  (after as { closed?: boolean }).closed === true && (before as { closed?: boolean }).closed !== true

// When a shelf is closed, seal the stamps of that shelf
export const SEAL_ON_CLOSE: FollowStepDef = {
  watches: SHELF,
  writes: [STAMP.id],
  reads: c => (closedNow(c.before, c.after) ? [{ subject: STAMP.id, where: [{ key: "shelf", eq: c.id }] }] : []),
  follow: (c, ctx) => ({
    records: closedNow(c.before, c.after)
      ? Object.values(ctx.records[STAMP.id] ?? {}).flatMap(r => {
          const stamp = r as z.output<typeof STAMP.record>
          return stamp.sealed ? [] : [{ subject: STAMP.id, id: stamp.id, record: { ...stamp, sealed: true as const } }]
        })
      : [],
  }),
}

// Copy of a diagram page's title (the id is the page id)
export const PAGE_TITLE = kit.defineSubject({
  id: "page-title",
  title: "page title",
  aiDescription:
    "The title of a drawing page (the id is the page's), kept as the page changes; gone when the page is removed.",
  record: z.strictObject({
    id: z.string().min(1),
    title: z.string(),
    gone: z.literal(true).optional(), // the page was deleted for good
  }),
})

// When a diagram page (wherever it is) is created, renamed or deleted for good, fix the copy of its title
export const COPY_DRAWING_TITLES: EntryFollowStepDef = {
  watches: { pagesOfType: "@matomezu/drawing:drawing" },
  writes: [PAGE_TITLE.id],
  follow: c => {
    if (c.entry !== "page") return {}
    if (c.after === "removed")
      return { records: [{ subject: PAGE_TITLE.id, id: c.id, record: { id: c.id, title: "", gone: true } }] }
    if (!c.kinds.includes("made") && !c.kinds.includes("title")) return {}
    return { records: [{ subject: PAGE_TITLE.id, id: c.id, record: { id: c.id, title: c.after.title } }] }
  },
}

export const EX14 = definePlugin(
  kit.plugin({
    subjects: [STAMP, PAGE_TITLE],
    actions: [STAMP_ADD],
    followSteps: [SEAL_ON_CLOSE, COPY_DRAWING_TITLES],
  }),
)

export default EX14

declare module "matomezu/catalog" {
  interface SubjectTable {
    "ex14:stamp": typeof STAMP
    "ex14:page-title": typeof PAGE_TITLE
  }
  interface ActionTable {
    "ex14:stamp-add": typeof STAMP_ADD
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
