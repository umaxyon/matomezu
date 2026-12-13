// ex13: example added plugin that uses both records and a screen (memo). It has its own subject (memo) with index keys.
// The action reads only the index keys of the memos on the same board to keep the limit; the screen reads the undone memos of one board with a condition and lists them
import { definePlugin, z } from "matomezu"
import { kit } from "./kit"

// Memo: board name, text, number per board, time it was done. The 3 index keys are used to search and sort
export const MEMO = kit.defineSubject({
  id: "memo",
  title: "memo",
  aiDescription: "A short memo on a board. Add one with ex13:memo-add.",
  record: z.strictObject({
    id: z.string(),
    board: z.string(),
    text: z.string().max(2000),
    order: z.number().int(),
    doneAt: z.string().optional(),
  }),
  keys: {
    board: { type: "text", of: m => m.board },
    order: { type: "number", of: m => m.order },
    doneAt: { type: "text", of: m => m.doneAt },
  },
  numbered: true,
  aiBrief: m => m.text,
  aiList: { order: { key: "order", dir: "desc" }, limit: 20 },
})

// Number of memos kept per board
const MEMO_MAX = 100

// Add a memo. It reads only the index keys of the memos on the same board (the contents cannot be opened). Over the limit, the oldest are deleted

export const MEMO_ADD = kit.defineAction({
  id: "memo-add",
  title: "add memo",
  aiDescription: "Add a memo to a board. The board keeps the newest 100 memos.",
  target: MEMO.id,
  args: z.strictObject({ board: z.string().min(1), text: z.string().min(1).max(2000) }),
  // A condition can use only the declared index keys and the types of their values (an undeclared name or a value of another type is a type error)
  reads: args => [{ subject: MEMO.id, where: [{ key: "board", eq: args.board }], keysOnly: true }],
  run: (now, args, ctx) => {
    if (now !== "none") return { declined: "this adds a new memo: leave on out" }
    if (!ctx.number) return { declined: "no memo number is given to this action" }
    const next = { id: ctx.newId(), board: args.board, text: args.text, order: ctx.number(args.board) }
    // Index key values have the declared types (`order` is a number)
    const old = Object.entries(ctx.keys?.[MEMO.id] ?? {}).sort(([, a], [, b]) => (a.order ?? 0) - (b.order ?? 0))
    const over = old.slice(0, Math.max(0, old.length + 1 - MEMO_MAX))
    return { next, others: over.map(([id]) => ({ id, record: "removed" as const })), result: { memo: next.id } }
  },
})

// Mark done. It reads only the one target record, so `reads` is not written
export const MEMO_DONE = kit.defineAction({
  id: "memo-done",
  title: "done memo",
  aiDescription: "Mark the memo named by on.record done.",
  target: MEMO.id,
  args: z.strictObject({}),
  run: (now, _, ctx) => {
    if (now === "none") return { declined: "name the memo with on.record" }
    if (now.doneAt) return { declined: "the memo is done already" }
    return { next: { ...now, doneAt: ctx.now }, result: {} }
  },
})

// Screen showing the memos of one board (the value passed is the board name; any number can be opened from the same definition)
export const MEMO_SCREEN = kit.defineScreen({
  id: "memo-screen",
  title: "memos",
  props: z.strictObject({ board: z.string().min(1) }),
})

export const EX13 = definePlugin(
  kit.plugin({ subjects: [MEMO], actions: [MEMO_ADD, MEMO_DONE], screens: [MEMO_SCREEN] }),
)
export default EX13

declare module "matomezu/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface SubjectTable {
    "ex13:memo": typeof MEMO
  }
  interface ActionTable {
    "ex13:memo-add": typeof MEMO_ADD
    "ex13:memo-done": typeof MEMO_DONE
  }
  interface ScreenTable {
    "ex13:memo-screen": typeof MEMO_SCREEN
  }
}
