import { expect, test } from "bun:test"
import { checkAll, projectsFrom, roomFor } from "../../scripts/typecheck"

test("typecheck は -p ごとの tsconfig を順に読む", () => {
  expect(projectsFrom(["-p", ".", "-p", "test/added-plugins/ex1"])).toEqual([".", "test/added-plugins/ex1"])
})

test("typecheck は -p の並びでない引数を断る", () => {
  expect(() => projectsFrom(["."])).toThrow()
  expect(() => projectsFrom(["-p"])).toThrow()
})

test("tsc をあといくつ起こせるかは、上限のある枠のうち空きのいちばん少ない所で決める", () => {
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

test("空きが足りない間は、流している tsc が終わるのを待ち、いつも 1 つは流す", async () => {
  const results = await checkAll(["a", "b"], 4, () => 0)
  expect(results.map(r => r.project)).toEqual(["a", "b"])
})
