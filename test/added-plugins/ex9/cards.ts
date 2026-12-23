// Cards and shelves of ex9: subjects (records) of actions it adds itself. Cards are numbered (one numbering scope). Names do not repeat (checked by reading the index key of cards with the same name in reads).
// A card points to a shelf (refers); adding a card to a closed shelf is stopped by the permission step (CLOSED_SHELF), based on the actual references after the action runs
import { proposable, proposedChange, z } from "matomezu"
import { kit } from "./kit"

export const SHELF = kit.defineSubject({
  id: "shelf",
  title: "shelf",
  aiDescription: "A shelf of cards: a name, and closed (no card can be added to a closed shelf).",
  record: z.strictObject({
    id: z.string().min(1),
    name: z.string().min(1).max(40),
    closed: z.boolean(),
    stamps: z.number().int().min(0).optional(), // number of stamps pressed (ex14 increases it, with permission)
  }),
  writableBy: ["ex14"], // ex14's actions may change the shelf (the owner allows it)
})

export const CARD = kit.defineSubject({
  id: "card",
  title: "card",
  aiDescription:
    "A card: a name, a number (the numbers go up from 1 and are not reused) and the shelf it is on (optional). Names are not repeated.",
  record: z.strictObject({
    id: z.string().min(1),
    name: z.string().min(1).max(40),
    no: z.number().int().min(1),
    shelf: z.string().min(1).optional(),
    locked: z.literal(true).optional(), // lock mark (base's lockable)
  }),
  refers: card => (card.shelf === undefined ? [] : [{ subject: SHELF.id, id: card.shelf }]),
  keys: { name: { type: "text", of: card => card.name } },
  numbered: true,
  lockable: true,
})

// Create and close a shelf
export const SHELF_ADD = kit.defineAction({
  id: "shelf-add",
  title: "add shelf",
  aiDescription: "Add an open shelf with the name. Returns the shelf's id.",
  target: SHELF.id,
  args: z.strictObject({ name: z.string().trim().min(1).max(40) }),
  run: (_now, args, ctx) => {
    const id = ctx.newId()
    return { next: { id, name: args.name, closed: false }, result: { shelf: id } }
  },
})
export const SHELF_CLOSE = kit.defineAction({
  id: "shelf-close",
  title: "close shelf",
  aiDescription: "Close the shelf named by on.record: no card can be added to it after that.",
  target: SHELF.id,
  args: z.strictObject({}),
  run: now =>
    now === "none"
      ? { declined: "name the shelf to close with on.record" }
      : { next: { ...now, closed: true }, result: {} },
})

// Rename a shelf: only the user does it, but an AI can ask the user to allow it once (proposable answers everything the args change, and the user sees it)
const SHELF_NAME = z.strictObject({ name: z.string().trim().min(1).max(40) })
export const SHELF_RENAME = kit.defineAction({
  id: "shelf-rename",
  title: "rename shelf",
  aiDescription: "Rename the shelf named by on.record (only the user; you can ask for it).",
  target: SHELF.id,
  userOnly: true,
  args: SHELF_NAME,
  proposable: proposable(SHELF_NAME, {
    reads: (_args, on) => (on === "none" ? [] : [{ subject: SHELF.id, id: on }]),
    changes: (args, on, read) => {
      const shelf = SHELF.record.safeParse(on === "none" ? on : read.record(SHELF.id, on))
      if (!shelf.success) return { declined: "name the shelf to rename with on.record" }
      const { name } = shelf.data
      return proposedChange(
        [{ message: kit.message("shelf {name}"), params: { name } }],
        { text: name },
        { text: args.name },
      )
    },
  }),
  run: (now, args) =>
    now === "none"
      ? { declined: "name the shelf to rename with on.record" }
      : { next: { ...now, name: args.name }, result: {} },
})

// Lock and unlock a card (a locked card refuses every action except these two; only the user can unlock)
export const CARD_LOCK = kit.defineAction({
  id: "card-lock",
  title: "lock card",
  aiDescription:
    "Lock the card named by on.record: while locked it cannot be changed or removed (only the user can unlock it).",
  lockSwitch: true,
  target: CARD.id,
  args: z.strictObject({}),
  run: now => {
    if (now === "none") return { declined: "name the card to lock with on.record" }
    if (now.locked) return { declined: "the card is locked already" }
    return { next: { ...now, locked: true as const }, result: {} }
  },
})
export const CARD_UNLOCK = kit.defineAction({
  id: "card-unlock",
  title: "unlock card",
  aiDescription: "Unlock the card named by on.record (only the user).",
  lockSwitch: true,
  userOnly: true,
  target: CARD.id,
  args: z.strictObject({}),
  run: now => {
    if (now === "none") return { declined: "name the card to unlock with on.record" }
    if (!now.locked) return { declined: "the card is not locked" }
    const { locked: _, ...rest } = now
    return { next: rest, result: {} }
  },
})

// Does not let cards be added to a closed shelf. It checks the actual references after the action runs (so it holds even if the action writes to a shelf other than the one in the arguments)
export const CLOSED_SHELF = kit.definePermission({
  id: "closed-shelf",
  title: "closedShelf",
  aiDescription: "the shelf is closed; no card can be added to it",
  denies: () => false,
  keeps: c =>
    c.kind !== "record" ||
    c.subject !== CARD.id ||
    c.before !== "none" ||
    !c.refs.some(r => r.subject === SHELF.id && r.record !== "none" && (r.record as { closed: boolean }).closed),
})

// Reads only the index key of cards with the same name (checking for a repeated name does not need the content)
const SAME_NAME = (name: string) => ({ subject: CARD.id, where: [{ key: "name", eq: name }], keysOnly: true }) as const

// Create a card: the name must not repeat. The host decides the number
export const CARD_ADD = kit.defineAction({
  id: "card-add",
  title: "add card",
  aiDescription: "Add a card with the name. Refused when a card has the name. Returns the card's id and number.",
  target: CARD.id,
  reads: args => [SAME_NAME(args.name)],
  args: z.strictObject({ name: z.string().trim().min(1).max(40), shelf: z.string().min(1).optional() }),
  run: (_now, args, ctx) => {
    const taken = Object.keys(ctx.keys?.[CARD.id] ?? {}).length > 0
    if (taken) return { declined: `a card named ${args.name} already exists` }
    const id = ctx.newId()
    if (!ctx.number) return { declined: "no card number is given to this action" } // only actions of a numbered subject receive it
    const no = ctx.number("all")
    return { next: { id, name: args.name, no, ...(args.shelf ? { shelf: args.shelf } : {}) }, result: { card: id, no } }
  },
})

// Rename a card (the number does not change)
export const CARD_RENAME = kit.defineAction({
  id: "card-rename",
  title: "rename card",
  aiDescription: "Rename the card named by on.record. Refused when another card has the name.",
  target: CARD.id,
  reads: args => [SAME_NAME(args.name)],
  args: z.strictObject({ name: z.string().trim().min(1).max(40) }),
  run: (now, args, ctx) => {
    if (now === "none") return { declined: "name the card to rename with on.record" }
    const taken = Object.keys(ctx.keys?.[CARD.id] ?? {}).some(id => id !== now.id)
    if (taken) return { declined: `a card named ${args.name} already exists` }
    return { next: { ...now, name: args.name }, result: {} }
  },
})

// Remove a card (its number is not given back)
export const CARD_REMOVE = kit.defineAction({
  id: "card-remove",
  title: "remove card",
  aiDescription: "Remove the card named by on.record. Its number is not reused.",
  target: CARD.id,
  args: z.strictObject({}),
  run: now =>
    now === "none" ? { declined: "name the card to remove with on.record" } : { next: "removed", result: {} },
})
