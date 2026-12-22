import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe as described, typecheckFailures } from "../../scripts/step-failures"
import { checkAll, projectsFrom, roomFor } from "../../scripts/typecheck"

const dir = mkdtempSync(join(tmpdir(), "matomezu-typecheck-"))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test("bun check の誤りは、50 件を超えても 1 件ずつ、テスターが読める行で出る", async () => {
  mkdirSync(join(dir, "src"))
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, types: [] }, include: ["src"] }),
  )
  for (let i = 0; i < 60; i++) writeFileSync(join(dir, "src", `f${i}.ts`), 'export const a: number = "x"\n')
  const [checked] = await checkAll([dir])
  expect(checked?.code).toBe(1)
  const failures = typecheckFailures(checked?.out ?? "")
  expect(failures).toHaveLength(60)
  expect(described(failures[0]!)).toContain("TS2322: Type 'string' is not assignable to type 'number'.")
})

test("typecheck は -p ごとの tsconfig を順に読む", () => {
  expect(projectsFrom(["-p", ".", "-p", "test/added-plugins/ex1"])).toEqual([".", "test/added-plugins/ex1"])
})

test("typecheck は -p の並びでない引数を断る", () => {
  expect(() => projectsFrom(["."])).toThrow()
  expect(() => projectsFrom(["-p"])).toThrow()
})

test("bun check をあといくつ起こせるかは、上限のある枠のうち空きのいちばん少ない所で決める", () => {
  const gb = (n: number) => n * 1024
  expect(roomFor([])).toBe(Number.POSITIVE_INFINITY)
  expect(roomFor([{ maxMB: gb(12), currentMB: gb(4), inactiveFileMB: 0 }], gb(2))).toBe(4)
  // すぐ返せるページキャッシュは空きに数える
  expect(roomFor([{ maxMB: gb(12), currentMB: gb(10), inactiveFileMB: gb(2) }], gb(2))).toBe(2)
  expect(
    roomFor(
      [
        { maxMB: gb(12), currentMB: gb(1), inactiveFileMB: 0 },
        { maxMB: gb(34), currentMB: gb(33), inactiveFileMB: 0 },
      ],
      gb(2),
    ),
  ).toBe(0)
})

test("空きが足りない間は、流している bun check が終わるのを待ち、いつも 1 つは流す", async () => {
  const results = await checkAll(["a", "b"], 4, () => 0)
  expect(results.map(r => r.project)).toEqual(["a", "b"])
})
