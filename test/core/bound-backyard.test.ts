// 消えたレコードのバックヤードのブック（core/mediator/bound-backyard.ts の backyardRemovals）: workKey が指すレコードが、直に消えても、
// 消えた先の片付けで消えても、そのブックを完全に消す事を返す。消えないレコードのブックは返さない
import { expect, test } from "bun:test"
import { z } from "zod"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { backyardIdOf } from "../../web/src/core/folders"
import { backyardRemovals } from "../../web/src/core/mediator"
import { sourceOf } from "../../web/src/core/record-source"
import { REMOVED, type RecordChange } from "../../web/src/core/records"

// 部屋（room）と、部屋ごとの作業（work。id は部屋の id。部屋が消えると消える）
const ROOM = { id: "room", record: z.strictObject({ id: z.string() }) }
const WORK = {
  id: "work",
  record: z.strictObject({ id: z.string() }),
  boundRecords: [{ subject: "room", reads: (gone: string) => ({ id: gone }), without: () => REMOVED }],
}
const CATALOG = {
  subjects: new Map([
    ["room", ROOM],
    ["work", WORK],
  ]),
  backyards: new Map([["y", {}]]),
} as unknown as CoreCatalog
const RECORDS = { room: { a: { id: "a" }, b: { id: "b" } }, work: { a: { id: "a" }, b: { id: "b" } } }
// バックヤード y に、作業 a・b と部屋 b のブックが在る書庫
const LIBRARY = {
  folders: {
    [backyardIdOf("y")]: {
      folderRole: "backyard",
      id: backyardIdOf("y"),
      backyard: "y",
      lineup: [
        { kind: "book", id: "wa", workKey: { subject: "work", id: "a" } },
        { kind: "book", id: "wb", workKey: { subject: "work", id: "b" } },
        { kind: "book", id: "rb", workKey: { subject: "room", id: "b" } },
      ],
    },
  },
} as never
const removed = (subject: string, id: string): RecordChange => ({ subject, id, record: REMOVED })
const purges = (records: readonly RecordChange[]) =>
  backyardRemovals(CATALOG, sourceOf(RECORDS), LIBRARY, records).map(f => [f.backyard, f.key.subject, f.key.id, f.does])

test("直に消したレコードのブックを消す", () => {
  expect(purges([removed("work", "a")])).toEqual([["y", "work", "a", "purge"]])
})

test("消えた先の片付けで消えたレコードのブックも、同じ書き込みで消す", () => {
  expect(purges([removed("room", "b")])).toEqual([
    ["y", "work", "b", "purge"],
    ["y", "room", "b", "purge"],
  ])
})

test("消えないレコード（直しただけ）のブックは消さない", () => {
  expect(purges([{ subject: "work", id: "a", record: { id: "a" } }])).toEqual([])
})
