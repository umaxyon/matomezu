import { expect, test } from "bun:test"
import { checkCoreCatalog } from "../../web/src/core/core-catalog-check"
import { migrated } from "../../web/src/core/def/migrate"
import { BUILTIN_PARTS } from "../support"

const MIGRATE_CODES = new Set(["E166", "E167", "E168"])

// ビルトインのアイテムの 1 つを changed に替えた台帳の、版の移し替えの決まりの問題（番号と移す元の版）
function itemProblems(changed: object) {
  const item = BUILTIN_PARTS.items[0]
  return checkCoreCatalog({
    ...BUILTIN_PARTS,
    items: BUILTIN_PARTS.items.map(i => (i === item ? { ...item, ...changed } : i)),
  } as never)
    .filter(p => MIGRATE_CODES.has(p.code))
    .map(p => `${p.code} ${(p.params as { from?: string }).from ?? ""}`.trim())
}

test("ビルトインの定義は、どれも版の移し替えの決まりを守る", () => {
  expect(checkCoreCatalog(BUILTIN_PARTS as never).filter(p => MIGRATE_CODES.has(p.code))).toEqual([])
})

test("版 2 以上は 1 から一つ前の版までの migrate を持ち、ほかの版の migrate を持たない", () => {
  const step = (d: unknown) => d
  expect(itemProblems({ version: 3, migrate: { 1: step, 2: step } })).toEqual([])
  expect(itemProblems({ version: 3, migrate: { 1: step } })).toEqual(["E166 2"])
  expect(itemProblems({ version: 1, migrate: { 1: step } })).toEqual(["E167 1"])
  expect(itemProblems({ version: 2, migrate: { 1: step, 0: step } })).toEqual(["E167 0"])
  expect(itemProblems({ version: 0 })).toEqual(["E168"])
  expect(itemProblems({ version: 1.5 })).toEqual(["E168"])
})

test("migrated は、移す元の版から今の版まで、関数を順につなぐ", () => {
  const def = {
    id: "@ex/p:shape",
    version: 3,
    migrate: {
      1: (d: unknown) => ({ ...(d as object), b: 1 }),
      2: (d: unknown) => ({ ...(d as object), c: (d as { b: number }).b + 1 }),
    },
  }
  expect(migrated(def, 1, { a: 0 })).toEqual({ a: 0, b: 1, c: 2 })
  expect(migrated(def, 2, { b: 5 })).toEqual({ b: 5, c: 6 })
  expect(migrated(def, 3, { z: 1 })).toEqual({ z: 1 })
})
