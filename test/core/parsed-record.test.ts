// 対象の定義で値を読む（parsedRecord）: 定義の record に合う物だけを、そのままの値で返し、無いか合わなければ NO_RECORD
import { expect, test } from "bun:test"
import { z } from "zod"
import { parsedRecord } from "../../web/src/core/record-source"
import { NO_RECORD } from "../../web/src/core/records"

const CARD = { record: z.object({ name: z.string() }) }

test("合う値はそのまま（定義に無いフィールドも落とさない）、合わない値と無い値は NO_RECORD", () => {
  const card = { name: "a", old: 1 }
  expect(parsedRecord(CARD, card)).toBe(card)
  expect(parsedRecord(CARD, { name: 1 })).toBe(NO_RECORD)
  expect(parsedRecord(CARD, undefined)).toBe(NO_RECORD)
  expect(parsedRecord(CARD, NO_RECORD)).toBe(NO_RECORD)
})
