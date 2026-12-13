// ex13 type-only checks (not run; the typecheck reads them): an index key can use only a declared name and the type of its value
import { z } from "matomezu"
import { MEMO } from ".."
import { kit } from "../kit"

export const TYPE_CHECKS = [
  kit.defineAction({
    id: "t1",
    title: "memo",
    aiDescription: "",
    target: MEMO.id,
    args: z.strictObject({}),
    // @ts-expect-error text is not an index key
    reads: () => [{ subject: MEMO.id, where: [{ key: "text", eq: "a" }] }],
    run: () => ({ declined: "this action only checks the types" }),
  }),
  kit.defineAction({
    id: "t2",
    title: "memo",
    aiDescription: "",
    target: MEMO.id,
    args: z.strictObject({}),
    // @ts-expect-error board is a string index key
    reads: () => [{ subject: MEMO.id, where: [{ key: "board", eq: 1 }] }],
    run: () => ({ declined: "this action only checks the types" }),
  }),
  kit.defineSubject({
    id: "t3",
    title: "memo",
    aiDescription: "",
    record: z.strictObject({ id: z.string(), board: z.string() }),
    // @ts-expect-error a number index key returns a number
    keys: { board: { type: "number", of: m => m.board } },
  }),
  kit.defineSubject({
    id: "t4",
    title: "memo",
    aiDescription: "",
    record: z.strictObject({ id: z.string(), board: z.string() }),
    keys: { board: { type: "text", of: m => m.board } },
    // @ts-expect-error only declared index keys can be used in the order
    aiList: { order: { key: "text", dir: "asc" }, limit: 20 },
  }),
]
