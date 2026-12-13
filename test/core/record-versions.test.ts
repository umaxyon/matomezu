// 今の対象の定義と違う版で書いたレコードの行を、今の版に合わせる（core/records.ts の matchRecordVersions）
import { expect, test } from "bun:test"
import { z } from "zod"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { matchRecordVersions } from "../../web/src/core/records"
import { warningText } from "../../web/src/core/warnings"
import { CORE_CATALOG } from "../support"

const MEMO = "@ex/memo:memo"

// 版 3 の種類 memo（版 1 → 2 で b を、2 → 3 で c を足す。版 1 の id が "boom" の物は移し替えが投げる）
const catalog: CoreCatalog = {
  ...CORE_CATALOG,
  subjects: new Map([
    ...CORE_CATALOG.subjects,
    [
      MEMO,
      {
        id: MEMO,
        version: 3,
        migrate: {
          1: (d: unknown) => {
            if ((d as { a?: string }).a === "boom") throw new Error("boom")
            return { ...(d as object), b: 1 }
          },
          2: (d: unknown) => ({ ...(d as object), c: 1 }),
        },
        record: z.strictObject({ a: z.string(), b: z.number(), c: z.number() }),
      } as never,
    ],
  ]),
}

test("古い版の行は今の版まで順に移し替え、形に合う物を書き直す物にして、種類のプラグインごとに数える", () => {
  const done = matchRecordVersions(catalog, [
    { subject: MEMO, id: "r1", record: { a: "x" }, defVersion: 1 },
    { subject: MEMO, id: "r2", record: { a: "y", b: 2 }, defVersion: 2 },
  ])
  expect(done.migrated).toEqual([
    { subject: MEMO, id: "r1", record: { a: "x", b: 1, c: 1 } },
    { subject: MEMO, id: "r2", record: { a: "y", b: 2, c: 1 } },
  ])
  expect(done.counts).toEqual([{ plugin: "@ex/memo", records: 2 }])
  expect(done.warnings).toEqual([])
})

test("定義より新しい版の行は W042、移し替えが投げた・移し替えても形に合わない行は W025 で、書き直さない。機能台帳に無い種類の行は何もしない", () => {
  const done = matchRecordVersions(catalog, [
    { subject: MEMO, id: "new", record: { a: "x", b: 1, c: 1 }, defVersion: 4 },
    { subject: MEMO, id: "boom", record: { a: "boom" }, defVersion: 1 },
    { subject: MEMO, id: "misfit", record: { a: 1 }, defVersion: 1 },
    { subject: "@ex/gone:gone", id: "g", record: {}, defVersion: 1 },
  ])
  expect(done.migrated).toEqual([])
  expect(done.counts).toEqual([])
  expect(done.warnings.map(w => [w.code, w.params?.id])).toEqual([
    ["W042", "new"],
    ["W025", "boom"],
    ["W025", "misfit"],
  ])
  expect(warningText(done.warnings[0]!)).toContain("newer version")
})
