// 紙・向き・可変ページかの変更を、形か線が紙に収まらないために断るときの理由（ノーマライズステップ pages/variable-pages.ts の断り）
import { expect, test } from "bun:test"
import { idInText } from "../../../web/src/core/id-in-text"
import { A3 } from "../../../web/src/plugins/base/looks/papers"
import { blocksOf, NEST_BOX } from "../../boxes"
import { DRAWING, testBook, testPage } from "../../lineup"
import { newStore, settled, worldRows } from "../../support"

const box = (id: string, x: number, y: number) => ({
  id,
  item: "@matomezu/shape:shape-rounded",
  x,
  y,
  w: 120,
  h: 48,
  props: {},
})
const line = (id: string, from: string, to: string) => ({
  id,
  item: "@matomezu/line:connector-line",
  from,
  to,
  props: {},
})
const FAR = [box("near", 100, 100), box("far", 900, 100)]
const TALL = { orientation: "portrait" } as const

test.each(["ブックの中", "ブックの外"])(
  "形が紙に入らない変更は、入らない形とページの id と、画面に出す理由を添えて断る: %sのページ",
  async where => {
    const page = testPage(DRAWING, "p1", { items: FAR })
    const inside = where === "ブックの中"
    const store = newStore({ books: [] })
    store.receive(
      { ...worldRows([testBook("b1", "本", inside ? [page] : [])], inside ? [] : [page]), settings: {} },
      [],
    )
    await settled()
    const done = store.actions.perform("@matomezu/base:page-update", TALL, { page: "p1" })
    expect(done).toMatchObject({
      ok: false,
      reason: "refused",
      message: "@matomezu/base:The shapes do not fit on the paper",
    })
    expect((done as { detail: string }).detail).toStartWith(
      `these shapes do not fit on the paper of page ${idInText("p1")}: far;`,
    )
  },
)

test("線だけが紙に入らない変更は、はみ出した線とページの id と、画面に出す理由を添えて断る", () => {
  // 上の端に並べた形の、間の形をよける線（over）が紙の上へ出る
  const items = [
    box("a", 100, 0),
    box("b", 300, 0),
    box("c", 500, 0),
    box("d", 100, 300),
    line("over", "a", "c"),
    line("in", "a", "d"),
  ]
  const store = newStore({ books: [testBook("b1", "本", [testPage(DRAWING, "p1", { items })])] })
  const done = store.actions.perform("@matomezu/base:page-update", { paper: A3.id }, { page: "p1" })
  expect(done).toMatchObject({
    ok: false,
    reason: "refused",
    message: "@matomezu/base:The lines do not fit on the paper",
  })
  expect((done as { detail: string }).detail).toStartWith(
    `lines go outside the paper of page ${idInText("p1")}: over (`,
  )
})

test("断りに挙げる形は、親が入らなければ親だけ、10 を超えたら残りの数だけ", () => {
  const many = Array.from({ length: 12 }, (_, i) => box(`s${i}`, 900, i * 50))
  const nest = {
    ...box("nest", 900, 700),
    item: NEST_BOX,
    w: 200,
    h: 90,
    props: {},
    blocks: blocksOf("nest", "nest"),
    shapes: [box("inner", 10, 10)],
  }
  const items = [nest, ...many]
  const store = newStore({ books: [testBook("b1", "本", [testPage(DRAWING, "p1", { items })])] })
  const done = store.actions.perform("@matomezu/base:page-update", TALL, { page: "p1" })
  expect((done as { detail: string }).detail).toContain(": nest, s0, s1, s2, s3, s4, s5, s6, s7, s8 and 3 more;")
})
