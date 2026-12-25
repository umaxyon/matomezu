// AI に見せる形（engine/ai-schema.ts）: $schema を外し、何度も出る部分を $defs に 1 回だけ書くこと。引数が合わない断りの文が、合わない所と、その引数の形だけを返すこと

import { expect, test } from "bun:test"
import { z } from "zod"
import { ENUM_REF } from "../../web/src/core/enum-ref"
import { aiCatalog } from "../../web/src/engine/ai-catalog"
import { aiSchema, badArgsText } from "../../web/src/engine/ai-schema"
import { perform } from "../../web/src/engine/host-perform"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { assemble } from "../../web/src/store/plugin"
import { drawingPage, testBook } from "../lineup"
import { worldRows } from "../support"

const ASSEMBLED = assemble(BUILTIN, [], BUILTIN_CONTROL_CENTER)
const CATALOG = ASSEMBLED.catalog.core

test("同じ部分は $defs に 1 回だけ書き、$schema の行は無い", () => {
  const long = z.enum(["one-long-choice", "another-long-choice", "a-third-long-choice", "and-a-fourth-one"])
  const got = aiSchema(
    z.strictObject({
      a: z.strictObject({ "@x/y:mode": long, n: z.number() }),
      b: z.strictObject({ "@x/y:mode": long, s: z.string() }),
    }),
    CATALOG,
  )
  expect(got.$schema).toBeUndefined()
  expect(got.$defs).toEqual({ mode: { type: "string", enum: long.options } })
  expect(JSON.stringify(got.properties)).toContain('"@x/y:mode":{"$ref":"#/$defs/mode"}')
  // 短い部分は、$ref のほうが長いのでまとめない
  expect(aiSchema(z.strictObject({ a: z.number(), b: z.number() }), CATALOG).$defs).toBeUndefined()
})

test("同じ形は書き出し直さず、列挙の値が変われば値の文だけ書き直す", () => {
  const value = (id: string) => ({ id, enum: "@x/y:kind", aiDescription: `about ${id}` })
  const having = (...ids: string[]) =>
    ({
      enums: new Map([["@x/y:kind", {}]]),
      enumValues: new Map(ids.map(id => [id, value(id)])),
    }) as unknown as typeof CATALOG
  const schema = z.strictObject({ kind: z.string().meta({ [ENUM_REF]: "@x/y:kind" }) })
  const one = aiSchema(schema, having("@x/y:a"))
  expect(aiSchema(schema, having("@x/y:a"))).toBe(one)
  const two = aiSchema(schema, having("@x/y:a", "@z/w:b"))
  expect(JSON.stringify(two)).toContain("about @z/w:b")
  expect(JSON.stringify(one)).not.toContain("about @z/w:b")
  expect(aiSchema(schema, having("@x/y:a"))).toEqual(one)
})

test("アクションの引数の形に $schema の行が無い", () => {
  expect(aiCatalog(ASSEMBLED).actions.every(a => !("$schema" in a.args))).toBe(true)
})

test("引数が合わない断りは、合わない所の行と、合わなかった一番上の引数の形（指す $defs ごと）だけ", () => {
  const args = aiSchema(
    z.strictObject({
      title: z.string().min(1).describe("the title"),
      list: z.array(z.strictObject({ kind: z.enum(["a", "b"]) })),
      other: z.string(),
    }),
    CATALOG,
  )
  const schema = z.strictObject({
    title: z.string().min(1),
    list: z.array(z.strictObject({ kind: z.enum(["a", "b"]) })),
    other: z.string(),
  })
  const issues = schema.safeParse({ title: "", list: [{ kind: "c" }], other: "x", extra: 1 }).error?.issues ?? []
  const text = badArgsText(args, issues)
  expect(text.split("\n")).toEqual([
    "title: Too small: expected string to have >=1 characters",
    'list[0].kind: Invalid option: expected one of "a"|"b"',
    "args does not take extra (it takes title, list, other)",
    `the args' title (JSON Schema): {"type":"string","minLength":1}`,
    `the args' list (JSON Schema): ${JSON.stringify(args.properties && (args.properties as Record<string, unknown>).list)}`,
  ])
})

test("ホストのエンジンの bad-args の断りは、合わない所を detail に書く", () => {
  const rows = worldRows([testBook("b1", "一", [drawingPage("p1")])])
  const done = perform(ASSEMBLED, {
    actions: [
      { now: "2026-12-03T00:00:00.000Z", action: "@matomezu/base:page-update", args: { title: 1 }, on: { page: "p1" } },
    ],
    settings: {},
    ...rows,
    actor: { kind: "user" as const },
  })
  expect(done).toMatchObject({ ok: false, reason: "bad-args", at: 0 })
  const detail = (done as { detail: string }).detail
  expect(detail).toStartWith("title: Invalid input: expected string, received number\n")
  expect(detail).toContain(`the args' title (JSON Schema): `)
  expect(detail.length).toBeLessThan(500)
})
