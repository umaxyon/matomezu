// 消えた先の片付け（対象の定義の boundRecords。core/mediator/bound-records.ts の boundRecordChanges）
import { expect, test } from "bun:test"
import { z } from "zod"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { boundRecordChanges } from "../../web/src/core/mediator"
import { sourceOf } from "../../web/src/core/record-source"
import { REMOVED, type RecordChange, type Records } from "../../web/src/core/records"

// 部屋（room）・部屋ごとの作業（work。id は部屋の id）・作業を指すメモ（memo の work）・部屋を並べる組（team の rooms）
const ROOM = { id: "room", record: z.strictObject({ id: z.string() }) }
const WORK = {
  id: "work",
  record: z.strictObject({ id: z.string() }),
  boundRecords: [{ subject: "room", reads: (gone: string) => ({ id: gone }), without: () => REMOVED }],
}
const MEMO = {
  id: "memo",
  record: z.strictObject({ id: z.string(), work: z.string().optional() }),
  keys: { work: { type: "text", of: (m: { work?: string }) => m.work } },
  boundRecords: [
    {
      subject: "work",
      reads: (gone: string) => ({ where: [{ key: "work", eq: gone }] }),
      without: (m: { id: string; work?: string }, gone: string) => (m.work === gone ? { id: m.id } : m),
    },
  ],
}
const TEAM = {
  id: "team",
  record: z.strictObject({ id: z.string(), rooms: z.array(z.string()).min(1) }),
  boundRecords: [
    {
      subject: "room",
      reads: () => ({ id: "t" }),
      without: (t: { id: string; rooms: string[] }, gone: string) => ({ ...t, rooms: t.rooms.filter(r => r !== gone) }),
    },
  ],
}

const catalogOf = (...subjects: object[]) =>
  ({ subjects: new Map(subjects.map(s => [(s as { id: string }).id, s])) }) as unknown as CoreCatalog
const removed = (subject: string, id: string): RecordChange => ({ subject, id, record: REMOVED })

test("直して消したレコードを指す物も続けて直し、指していない物は変えない", () => {
  const records: Records = {
    room: { a: { id: "a" }, b: { id: "b" } },
    work: { a: { id: "a" }, b: { id: "b" } },
    memo: { m1: { id: "m1", work: "a" }, m2: { id: "m2", work: "b" }, m3: { id: "m3" } },
  }
  const out = boundRecordChanges(catalogOf(ROOM, WORK, MEMO), sourceOf(records), [removed("room", "a")])
  expect(out).toEqual({ changes: [removed("work", "a"), { subject: "memo", id: "m1", record: { id: "m1" } }] })
})

test("外した形が種類の形に合わなければ、その種類を返す（E338）", () => {
  const records: Records = { room: { a: { id: "a" } }, team: { t: { id: "t", rooms: ["a"] } } }
  const out = boundRecordChanges(catalogOf(ROOM, TEAM), sourceOf(records), [removed("room", "a")])
  expect(out).toEqual({ wrongShape: "team" })
})

test("同じ書き込みで作った・直したレコードは、その後の値から直す", () => {
  const records: Records = {
    work: { a: { id: "a" } },
    memo: { m1: { id: "m1", work: "x" } },
  }
  // 同じ書き込みで m1 を a に向け直し、m2 を作り、a を消す（書く前の m1 は条件に合わない）
  const out = boundRecordChanges(catalogOf(WORK, MEMO), sourceOf(records), [
    { subject: "memo", id: "m1", record: { id: "m1", work: "a" } },
    { subject: "memo", id: "m2", record: { id: "m2", work: "a" } },
    removed("work", "a"),
  ])
  expect(out).toEqual({
    changes: [
      { subject: "memo", id: "m1", record: { id: "m1" } },
      { subject: "memo", id: "m2", record: { id: "m2" } },
    ],
  })
})

test("同じ書き込みで作った・直したレコードのうち、消えたレコードを指さない物は、指す物を消す種類でも残す", () => {
  const LOG = {
    ...MEMO,
    id: "log",
    boundRecords: [
      { subject: "work", reads: (gone: string) => ({ where: [{ key: "work", eq: gone }] }), without: () => REMOVED },
    ],
  }
  const records: Records = { work: { a: { id: "a" }, b: { id: "b" } }, log: { l1: { id: "l1", work: "a" } } }
  // l1 は b に向け直し、l2 は b の物、l3 は a の物として作り、a を消す
  const out = boundRecordChanges(catalogOf(WORK, LOG), sourceOf(records), [
    { subject: "log", id: "l1", record: { id: "l1", work: "b" } },
    { subject: "log", id: "l2", record: { id: "l2", work: "b" } },
    { subject: "log", id: "l3", record: { id: "l3", work: "a" } },
    removed("work", "a"),
  ])
  expect(out).toEqual({ changes: [removed("log", "l3")] })
})

test("消えたレコードを指す物が無ければ、何も変えない", () => {
  const records: Records = { room: { a: { id: "a" } }, team: { t: { id: "t", rooms: ["b"] } } }
  expect(boundRecordChanges(catalogOf(ROOM, TEAM), sourceOf(records), [removed("room", "a")])).toEqual({
    changes: [],
  })
})
