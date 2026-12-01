// 印刷する並びの参照エントリを、指す先の物に置き換える（base の print-preview/referred.ts）

import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import type { Library } from "../../../web/src/core/folders"
import { bookOf, libraryOf } from "../../../web/src/core/folders-books"
import { withChanges } from "../../../web/src/core/folders-changes"
import { performIn, type World } from "../../../web/src/core/perform-world"
import type { AnyPage } from "../../../web/src/core/schema/book"
import { referredLineup } from "../../../web/src/plugins/base/print-preview/referred"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../../lineup"
import { CORE_CATALOG, libraryWith, sequence } from "../../support"

const base = (id: string) => `@matomezu/base:${id}`

const ctxOf = () =>
  ({
    catalog: CORE_CATALOG,
    controlCenter: "@matomezu/control-center:control-center",
    lang: "en" as const,
    newId: sequence(),
    now: "2026-01-01T00:00:00.000Z",
    today: "2026-01-01",
    actor: USER,
  }) as unknown as Parameters<typeof performIn>[4]

const worldOf = (library: Library): World => ({ ...library, settings: {}, annotations: {}, records: {}, counters: {} })

// ブック A（図 a1 と、スライドのバインダ n1）と、ブック B（図 b1）と、ブックの外の図 o1
const start = () =>
  worldOf(
    libraryWith(
      [
        testBook("A", "A", [
          drawingPage("a1", { title: "全体図" }),
          testBinder("x1", "説明", SLIDE, testPage(SLIDE, "s1", { title: "1" }) as AnyPage),
        ]),
        testBook("B", "B", [drawingPage("b1", { title: "設計" })]),
      ],
      [drawingPage("o1", { title: "外" })],
    ),
  )

// world で、宛先 on に action を行った後の世界（断られたら、その断り）
function after(world: World, action: string, args: unknown, on?: Parameters<typeof performIn>[3]) {
  const done = performIn(world, base(action), args, on, ctxOf())
  if (!done.ok) return done
  return { ...world, ...withChanges(world, done.changes ?? { pages: {}, folders: {} }), result: done.result }
}

const added = (world: World, of: { kind: "page" | "binder"; id: string }) => {
  const done = after(world, "reference-add", { of }, { book: "B" })
  if (!("result" in done)) throw new Error(JSON.stringify(done))
  return done
}

test("参照エントリを指す先の物に置き換えた並び（印刷）: ページ・バインダは中身ごと並びの所に入り、指す先が見えない物は飛ばす", () => {
  const world = added(added(added(start(), { kind: "page", id: "a1" }), { kind: "binder", id: "x1" }), {
    kind: "page",
    id: "o1",
  })
  const lineupOf = (w: World) => referredLineup({ ...w, books: libraryOf(w) }, bookOf(w, "B")?.lineup ?? [])
  const done = lineupOf(world)
  expect(done.lineup.map(e => e.id)).toEqual(["b1", "a1", "x1", "o1"])
  expect(done.lineup[2]?.kind === "binder" && done.lineup[2].lineup.map(p => p.id)).toEqual(["s1"])
  expect([...done.referred].map(([page, r]) => [page, r.outermost])).toEqual([
    ["a1", "A"],
    ["s1", "A"],
    ["o1", "o1"],
  ])
  const trashed = after(world, "entry-trash", { entry: "A" }) as World
  expect(lineupOf(trashed).lineup.map(e => e.id)).toEqual(["b1", "o1"])
})
