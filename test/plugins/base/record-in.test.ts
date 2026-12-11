// 読み口からレコードを種類の定義で読む（recordIn）: 定義の record に合う物だけを返し、無いか合わなければ NO_RECORD
import { expect, test } from "bun:test"
import { z } from "zod"
import { NO_RECORD } from "../../../web/src/core/records"
import { recordIn } from "../../../web/src/plugins/base/utils/record-in"

const CARD = { id: "@ex/rec:card", record: z.object({ name: z.string() }) }

test("読み口から種類の id で読む", () => {
  const rows: Record<string, unknown> = { c1: { name: "a" }, c2: { name: 2 } }
  const read = { record: (subject: string, id: string) => (subject === CARD.id ? (rows[id] ?? NO_RECORD) : NO_RECORD) }
  expect(recordIn(read, CARD, "c1")).toEqual({ name: "a" })
  expect(recordIn(read, CARD, "c2")).toBe(NO_RECORD)
  expect(recordIn(read, CARD, "c3")).toBe(NO_RECORD)
})
