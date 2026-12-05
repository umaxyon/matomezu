import { expect, test } from "bun:test"
import { join } from "node:path"
import { ALWAYS, PRELOAD, selectUnitTests } from "../../scripts/unit-select"

const root = join(import.meta.dir, "../..")

test("設定と依存のファイル、preload が読む物が変われば全部を流す", () => {
  expect(selectUnitTests(root, ["package.json"])).toEqual({ kind: "all" })
  expect(selectUnitTests(root, ["bun.lock", "docs/a.md"])).toEqual({ kind: "all" })
  expect(selectUnitTests(root, [PRELOAD])).toEqual({ kind: "all" })
})

test("スクリプトの直しには、それを読むテストと test/rules だけを選ぶ", () => {
  const s = selectUnitTests(root, ["scripts/unit-select.ts"])
  if (s.kind !== "some") throw new Error("all")
  expect(s.tests).toContain("test/scripts/unit-select.test.ts")
  expect(s.tests.filter(t => !t.startsWith(ALWAYS)).every(t => t.startsWith("test/scripts/"))).toBe(true)
})

test("どのテストも読まない物の直しには、test/rules だけ", () => {
  const s = selectUnitTests(root, ["docs/concept.md"])
  if (s.kind !== "some") throw new Error("all")
  expect(s.tests.length).toBeGreaterThan(0)
  expect(s.tests.every(t => t.startsWith(ALWAYS))).toBe(true)
})
