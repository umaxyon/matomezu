// 後読みフィールド（対象の定義の heldLater）: 抜いた行・その形の確かめ・宣言の誤り（E171）と、
// 中身を持っていないレコードを読んだアクションが、行わずに足りないレコードを返すこと
import { expect, test } from "bun:test"
import { z } from "zod"
import { USER } from "../../web/src/core/actor"
import { performBulk } from "../../web/src/core/bulk"
import { checkCoreCatalog } from "../../web/src/core/core-catalog-check"
import type { SubjectDef } from "../../web/src/core/def/subject"
import { isUnheldRecord, unheldRecordOf } from "../../web/src/core/held-records"
import { performIn, type World } from "../../web/src/core/perform-world"
import { parsedRecord, shownRecord, sourceOf } from "../../web/src/core/record-source"
import { NO_RECORD, REMOVED } from "../../web/src/core/records"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { assemble, type Plugin } from "../../web/src/store/plugin"
import { yardCtx, yardWorld } from "../backyard"
import { BUILTIN_PARTS } from "../support"

const NOTE = "@ex/p:note"
const RECORD = z.strictObject({
  id: z.string(),
  lane: z.string(),
  done: z.string().optional(),
  body: z.string().default(""),
})
type Note = z.output<typeof RECORD>
const LATER = { fields: ["body"], onlyWith: "done" } as const
const WHOLE: Note = { id: "n1", lane: "a", done: "2026-12-01", body: "long" }
const OPEN: Note = { id: "n2", lane: "a", body: "open" }
const row = (n: Note) => unheldRecordOf(LATER, n)

const action = (name: string, run: unknown) => ({
  id: `@ex/p:${name}`,
  title: "@matomezu/base:Restore",
  aiDescription: "x",
  target: NOTE,
  reads: () => [{ subject: NOTE, where: [] }],
  args: z.strictObject({}),
  run,
})
const swallowed = (n: Note) => {
  try {
    return n.body
  } catch {
    return "nothing"
  }
}
const CATALOG = assemble(
  BUILTIN,
  [
    {
      id: "@ex/p",
      subjects: [
        {
          id: NOTE,
          title: "@matomezu/base:Restore",
          aiDescription: "x",
          record: RECORD,
          heldLater: LATER,
          keys: { lane: { type: "text", of: (n: Note) => n.lane } },
        },
      ],
      actions: [
        action("move", (n: Note) => ({ next: { ...n, lane: "b" }, result: {} })),
        action("lane", (n: Note) => ({ next: n, result: { lane: n.lane } })),
        action("remove", () => ({ next: REMOVED, result: {} })),
        action("swallow", (n: Note) => ({ next: n, result: { body: swallowed(n) } })),
        action("lanes", (n: Note, _: unknown, ctx: { records: Record<string, Record<string, unknown>> }) => ({
          next: n,
          result: { n: Object.values(ctx.records[NOTE] ?? {}).filter(r => parsedRecord(KIND, r) !== NO_RECORD).length },
        })),
      ],
    } as unknown as Plugin,
  ],
  BUILTIN_CONTROL_CENTER,
).catalog.core
const KIND = { record: RECORD, heldLater: LATER }

const worldWith = (...notes: unknown[]): World => ({
  ...yardWorld(),
  records: { [NOTE]: Object.fromEntries(notes.map(n => [(n as Note).id, n])) },
})
const done = (world: World, name: string, record = "n1") =>
  performIn(world, `@ex/p:${name}` as never, {} as never, { record } as never, yardCtx(USER, { catalog: CATALOG }))
const NEEDS = { ok: false, reason: "needs-rows", books: [], records: [{ subject: NOTE, id: "n1" }] }

test("後読みフィールドを抜いた行は、条件のフィールドが在るレコードだけで、抜く物が無ければそのまま", () => {
  expect(row(WHOLE)).toEqual({ id: "n1", lane: "a", done: "2026-12-01", "@unheld": true })
  expect(row(OPEN)).toBe(OPEN)
  const bare = { id: "n3", lane: "a", done: "x" }
  expect(unheldRecordOf(LATER, bare)).toBe(bare)
  expect(unheldRecordOf(undefined, WHOLE)).toBe(WHOLE)
})

test("parsedRecord は、持っていない行を抜いた形で、持っているレコードを全部の形で確かめる", () => {
  const light = row(WHOLE)
  expect(parsedRecord(KIND, light)).toBe(light as never)
  expect(parsedRecord(KIND, OPEN)).toBe(OPEN)
  expect(parsedRecord(KIND, { ...(light as object), lane: 1 })).toBe(NO_RECORD)
  expect(parsedRecord({ record: RECORD }, light)).toBe(NO_RECORD)
})

test("shownRecord は、中身を持っていても、後読みフィールドを抜いた形で確かめる", () => {
  const broken = { ...WHOLE, [LATER.fields[0]]: 1 }
  expect(parsedRecord(KIND, broken)).toBe(NO_RECORD)
  expect(shownRecord(KIND, broken)).toBe(broken as never)
  expect(shownRecord(KIND, row(WHOLE))).toEqual(row(WHOLE) as never)
  expect(shownRecord(KIND, { ...broken, lane: 1 })).toBe(NO_RECORD)
  // 後から渡さないレコードは、全部の形で確かめる
  expect(shownRecord(KIND, { ...OPEN, [LATER.fields[0]]: 1 })).toBe(NO_RECORD)
  expect(shownRecord(KIND, undefined)).toBe(NO_RECORD)
})

test("持っていないレコードの後読みフィールドを読むアクションは、行わずに足りないレコードを返す", () => {
  const light = worldWith(row(WHOLE), row(OPEN))
  expect(done(light, "move")).toEqual(NEEDS as never)
  // 途中で受け止めても、足りないと分かる
  expect(done(light, "swallow")).toEqual(NEEDS as never)
  expect(done(light, "move", "n2")).toMatchObject({ ok: true, records: [{ id: "n2", record: { ...OPEN, lane: "b" } }] })
})

test("後読みフィールドを読まないアクションは、持っていない行でも、全部のレコードと同じ結果", () => {
  const light = worldWith(row(WHOLE), row(OPEN))
  const whole = worldWith(WHOLE, OPEN)
  for (const name of ["lane", "remove", "lanes"]) {
    const got = done(light, name)
    expect(got).toMatchObject({ ok: true })
    expect(got).toEqual(done(whole, name))
  }
  expect(done(light, "lanes")).toMatchObject({ result: { n: 2 } })
})

test("バルクでも、足りないアクションの番号と足りないレコードを返す", () => {
  const step = (name: string, record: string) => ({
    action: `@ex/p:${name}`,
    args: {},
    on: { record },
    now: "2026-12-01T00:00:00.000Z",
    today: "2026-12-01",
    newId: () => "x",
  })
  const bulk = (world: World) =>
    performBulk(world, [step("move", "n2"), step("move", "n1")] as never, yardCtx(USER, { catalog: CATALOG }) as never)
  expect(bulk(worldWith(row(WHOLE), row(OPEN)))).toEqual({ ...NEEDS, at: 1 } as never)
  expect(bulk(worldWith(WHOLE, OPEN))).toMatchObject({ ok: true })
  // ホストのエンジンの読み口（中身を持っていない行が無い）は、そのまま読む
  const { mayBeUnheld: _, ...host } = sourceOf({ [NOTE]: { n1: WHOLE } })
  expect(done({ ...worldWith(), source: host }, "move")).toMatchObject({ ok: true })
})

test("後読みフィールドの宣言の誤りは E171", () => {
  const first = BUILTIN_PARTS.subjects[0] as SubjectDef
  const codesWith = (over: object) =>
    checkCoreCatalog({
      ...BUILTIN_PARTS,
      subjects: [
        ...BUILTIN_PARTS.subjects,
        { ...first, id: "@matomezu/base:zz", role: undefined, record: RECORD, keys: {}, heldLater: LATER, ...over },
      ],
    } as never)
      .map(p => p.code)
      .filter(c => c === "E171")
  expect(codesWith({})).toEqual([])
  for (const heldLater of [
    { fields: [] },
    { fields: ["nothing"] },
    { fields: ["id"] },
    { fields: ["body"], onlyWith: "nothing" },
    { fields: ["body"], onlyWith: "body" },
    { fields: ["body"], onlyWith: "lane" },
  ])
    expect(codesWith({ heldLater })).toEqual(["E171"])
  expect(codesWith({ record: RECORD.refine(() => true) })).toEqual(["E171"])
  expect(codesWith({ record: RECORD.extend({ "@unheld": z.string() }) })).toEqual(["E171"])
  expect(isUnheldRecord(WHOLE)).toBe(false)
})

test("抜き方は、常駐（internal/server の unheldRecord）と同じ表のとおり", async () => {
  const cases = (await Bun.file("internal/server/testdata/unheld-records.json").json()) as {
    why: string
    later: { fields: string[]; onlyWith?: string }
    record: Record<string, unknown>
    row: unknown
  }[]
  expect(cases.length).toBeGreaterThan(0)
  for (const c of cases) expect(unheldRecordOf(c.later, c.record), c.why).toEqual(c.row)
})
