// プロジェクトの版 1 は、作業中のレーンをレーンごとの印（working）で、いくつでも持つ。版 2 は workingLane の 1 つ
import { expect, test } from "bun:test"
import { migrated } from "../../../web/src/core/def/migrate"
import { PROJECT } from "../../../web/src/plugins/taskboard/project"
import { fullProject } from "../../taskboard-fixtures"

const lane = (id: string, mark: object = {}) => ({
  kind: "lane" as const,
  id,
  name: id,
  prompt: "",
  cardSize: "inherit" as const,
  ...mark,
})
const unsorted = { kind: "unsorted" as const, shown: false }
const { workingLane: _none, ...base } = fullProject({ lanes: [lane("done"), unsorted], doneLane: "done" })

test("版 1 のプロジェクトの作業中の印は、並びで最初のレーンだけが workingLane になり、どの行からも消える", () => {
  const old = {
    ...base,
    lanes: [lane("todo"), lane("doing", { working: true }), lane("review", { working: true }), lane("done"), unsorted],
  }
  const now = migrated(PROJECT, 1, old)
  expect(now).toEqual({
    ...base,
    lanes: [lane("todo"), lane("doing"), lane("review"), lane("done"), unsorted],
    workingLane: "doing",
  })
  expect(PROJECT.record.safeParse(now).success).toBe(true)
})

test("作業中の印が無ければ workingLane も無い。形の違う物はそのまま", () => {
  const now = migrated(PROJECT, 1, base)
  expect(now).toEqual(base)
  expect(PROJECT.record.safeParse(now).success).toBe(true)
  expect(migrated(PROJECT, 1, "x")).toBe("x")
  expect(migrated(PROJECT, 1, { id: "p" })).toEqual({ id: "p" })
})
