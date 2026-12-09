import { describe, expect, test } from "bun:test"
import { z } from "zod"
import { idRef, idRefPaths } from "../../web/src/core/id-ref"
import { aiSchema } from "../../web/src/engine/ai-schema"

const ID = idRef(z.string().min(1))

describe("idRefPaths", () => {
  test("印の付いた所の文字の道を返す（作り直した形・optional・並び・入れ子も辿る）", () => {
    const schema = z.strictObject({
      page: ID.describe("the page"),
      title: z.string(),
      many: z.array(ID).optional(),
      list: idRef(z.array(z.string())),
      nested: z.strictObject({ of: z.strictObject({ id: ID }) }).optional(),
    })
    const value = { page: "aaaa1111", title: "bbbb2222", many: ["c", "d"], list: ["e"], nested: { of: { id: "f" } } }
    expect(idRefPaths(schema, value)).toEqual([["page"], ["many", 0], ["many", 1], ["list", 0], ["nested", "of", "id"]])
  })

  test("形に合わない値でも辿る（頭 8 文字は 64 文字の形に合わないが、印の所として返す）", () => {
    expect(
      idRefPaths(z.strictObject({ asset: idRef(z.string().regex(/^[0-9a-f]{64}$/)) }), { asset: "abcd1234" }),
    ).toEqual([["asset"]])
  })

  test("union は、値に合いそうな枝の全部が付けている道だけ", () => {
    const fields = z.union([
      z.strictObject({ question: z.string(), detail: ID.optional() }),
      z.strictObject({ text: z.string() }),
      z.strictObject({ detail: z.string() }),
    ])
    expect(idRefPaths(fields, { question: "q", detail: "x" })).toEqual([["detail"]])
    expect(idRefPaths(fields, { detail: "x" })).toEqual([])
    const kinds = z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("page"), id: ID }),
      z.strictObject({ kind: z.literal("note"), id: z.string() }),
    ])
    expect(idRefPaths(kinds, { kind: "page", id: "x" })).toEqual([["id"]])
    expect(idRefPaths(kinds, { kind: "note", id: "x" })).toEqual([])
  })
})

test("AI に見せる形には印を出さない（印の有る無しで同じ）", () => {
  const marked = z.strictObject({ page: ID, pages: z.array(ID) })
  const plain = z.strictObject({ page: z.string().min(1), pages: z.array(z.string().min(1)) })
  const catalog = { enums: new Map(), enumValues: new Map() }
  expect(aiSchema(marked, catalog)).toEqual(aiSchema(plain, catalog))
})
