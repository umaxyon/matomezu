// Checks, for ex9 (adding its own subject), that actions create, edit and remove cards (records) one at a time, never reuse numbers, and refuse a repeated name
import { expect, test } from "bun:test"
import { BUILTIN, BUILTIN_CONTROL_CENTER, createMatomezu } from "matomezu/testing"
import EX9 from ".."
import { SHELF_RENAME } from "../cards"

const make = () =>
  createMatomezu({
    plugins: BUILTIN,
    added: [EX9],
    controlCenter: BUILTIN_CONTROL_CENTER,
    lang: "ja",
  })

test("creating a card numbers it from 1, a repeated name is refused, and a removed number is not given back", () => {
  const instance = make()
  const { perform } = instance.actions
  const first = perform("ex9:card-add", { name: "りんご" })
  expect(first.ok && first.result).toMatchObject({ no: 1 })
  expect(perform("ex9:card-add", { name: "りんご" }).ok).toBe(false)
  const second = perform("ex9:card-add", { name: "みかん" })
  expect(second.ok && second.result).toMatchObject({ no: 2 })
  const cards = instance.state.getState().records["ex9:card"] ?? {}
  expect(Object.values(cards).map(c => (c as { name: string }).name)).toEqual(["りんご", "みかん"])

  const apple = first.ok ? (first.result as { card: string }).card : ""
  expect(perform("ex9:card-rename", { name: "みかん" }, { record: apple }).ok).toBe(false)
  expect(perform("ex9:card-rename", { name: "もも" }, { record: apple }).ok).toBe(true)
  expect(perform("ex9:card-remove", {}, { record: apple }).ok).toBe(true)
  const third = perform("ex9:card-add", { name: "ぶどう" })
  expect(third.ok && third.result).toMatchObject({ no: 3 })
  expect(perform("ex9:card-remove", {}, { record: "nothing" })).toMatchObject({ ok: false, reason: "no-record" })
})

test("cards cannot be added to a closed shelf. They cannot be added if the shelf does not exist (a reference not in reads cannot be resolved), but can be added to an open shelf. Even when the shelf is given as an argument, what is checked is the reference after the action runs", () => {
  const instance = make()
  const { perform } = instance.actions
  const shelf = perform("ex9:shelf-add", { name: "本棚" })
  const id = shelf.ok ? (shelf.result as { shelf: string }).shelf : ""
  expect(perform("ex9:card-add", { name: "a", shelf: id }).ok).toBe(true)
  expect(perform("ex9:shelf-close", {}, { record: id }).ok).toBe(true)
  expect(perform("ex9:card-add", { name: "b", shelf: id })).toMatchObject({
    ok: false,
    reason: "denied",
    permission: "ex9:closed-shelf",
  })
  // Cards of a closed shelf can still be edited and removed (only adding is stopped)
  const cards = Object.values(instance.state.getState().records["ex9:card"] ?? {}) as { id: string }[]
  expect(perform("ex9:card-rename", { name: "z" }, { record: cards[0]!.id }).ok).toBe(true)
  // A card that points to no shelf can always be added
  expect(perform("ex9:card-add", { name: "c" }).ok).toBe(true)
})

test("a locked card is neither changed nor removed except by unlocking. Only the user can unlock", () => {
  const instance = make()
  const { perform } = instance.actions
  const made = perform("ex9:card-add", { name: "a" })
  const id = made.ok ? (made.result as { card: string }).card : ""
  expect(perform("ex9:card-lock", {}, { record: id }).ok).toBe(true)
  const locked = { record: id }
  expect(perform("ex9:card-rename", { name: "b" }, locked)).toMatchObject({
    ok: false,
    reason: "denied",
    permission: "@matomezu/base:lock",
  })
  expect(perform("ex9:card-remove", {}, locked)).toMatchObject({
    ok: false,
    reason: "denied",
    permission: "@matomezu/base:lock",
  })
  // The user can unlock. Once unlocked, it can be edited
  expect(perform("ex9:card-unlock", {}, locked).ok).toBe(true)
  expect(perform("ex9:card-rename", { name: "b" }, locked).ok).toBe(true)
})

test("an AI can ask the user to allow the rename of a shelf: it answers the name now and the name after, and nothing when they are the same", () => {
  const shelf = { id: "s1", name: "old", closed: false }
  const changes = (args: unknown, on: string) =>
    SHELF_RENAME.proposable!.changes(args, on, {
      record: (_subject, id) => (id === "s1" ? shelf : "none"),
      keys: {},
      library: { pages: {}, folders: {} },
      naming: { catalog: make().catalog.core, lang: "en" },
    })
  expect(changes({ name: "new" }, "s1")).toEqual([
    {
      where: [{ message: "ex9:shelf {name}", params: { name: "old" } }],
      before: { text: "old" },
      after: { text: "new" },
    },
  ])
  expect(changes({ name: "old" }, "s1")).toEqual([])
  expect(changes({ name: 1 }, "s1")).toMatchObject({ declined: expect.stringContaining("name") })
  expect(changes({ name: "new" }, "none")).toMatchObject({ declined: expect.any(String) })
})
