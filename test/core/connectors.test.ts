// つなぐもの（線など）を種類ごとに分ける byConnector（core/placed.ts）
import { expect, test } from "bun:test"
import { byConnector, type ItemPage } from "../../web/src/core/placed"
import { NEST_BOX } from "../boxes"
import { drawingPage } from "../lineup"
import { CORE_CATALOG } from "../support"

const LINE = "@matomezu/line:connector-line"

const page = (items: object[]): ItemPage => drawingPage("p1", { title: "", items })
const box = (id: string, x: number) => ({ id, item: NEST_BOX, x, y: 100, w: 100, h: 60, props: {} })
const line = (id: string, from: string, to: string, props: Record<string, unknown> = {}) => ({
  id,
  item: LINE,
  from,
  to,
  props: { route: "straight", ...props },
})

test("byConnector は、つなぐものを定義ごとに置いた順で分け、機能台帳に無いつなぐものは入れない", () => {
  const groups = byConnector(
    CORE_CATALOG,
    page([
      box("a", 100),
      line("l1", "a", "b"),
      { id: "g", item: "@other:gone", from: "a", to: "b", props: {} },
      box("b", 400),
      line("l2", "b", "a"),
    ]),
  )
  expect(groups.map(([def, list]) => [def.id, list.map(c => c.id)])).toEqual([[LINE, ["l1", "l2"]]])
})
