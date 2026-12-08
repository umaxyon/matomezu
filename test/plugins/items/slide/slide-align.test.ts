// 描画シェイプを揃える・同じ間隔で並べる・決めた空きで並べる（plugins/items/slide の slide-align・slide-distribute・slide-space）

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { createBookIn } from "../../../../web/src/plugins/base"
import { paperSize } from "../../../../web/src/plugins/base/place/grow"
import {
  SLIDE_ALIGN,
  SLIDE_DISTRIBUTE,
  SLIDE_PLACE,
  SLIDE_SPACE,
} from "../../../../web/src/plugins/items/slide/actions"
import { createMatomezu } from "../../../../web/src/store/create"
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../../../lineup"
import { CORE_CATALOG, newStore, sequence } from "../../../support"

const RECTANGLE = "@matomezu/slide:slide-rectangle"
const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box"

function setup() {
  const instance = createMatomezu({
    plugins: BUILTIN,
    controlCenter: BUILTIN_CONTROL_CENTER,
    newId: sequence(),
  })
  // スライドのバインダに 1 枚入れたブックを作る
  createBookIn(instance, "s1", {
    into: HOME_ID,
    title: "スライド",
    page: { type: "@matomezu/slide-page:slide", title: "1", into: { newBinder: "スライド" } },
  })
  const book = Object.keys(instance.state.getState().books).at(-1) as string
  const perform = (id: string, args: object, on: { book: string } | { page: string } = { book }) =>
    (
      instance.actions as unknown as {
        perform(id: string, a: object, on: { book: string } | { page: string }): { ok: boolean; result?: unknown }
      }
    ).perform(id, args, on)
  const slide = () =>
    pagesOf(instance.state.getState().books[book]!)[0] as { id: string; slide?: Record<string, unknown>[] }
  const page = slide()?.id as string
  return { perform, page, slide: () => slide()?.slide ?? [] }
}

// 四角を置いて id を返す（rotation を書けば回す）
function place(s: ReturnType<typeof setup>, x: number, y: number, w: number, h: number, rotation?: number): string {
  const props = rotation === undefined ? {} : { rotation }
  const r = s.perform(SLIDE_PLACE.id, { item: RECTANGLE, at: { x, y }, w, h, props }, { page: s.page })
  return (r.result as { item: string }).item
}
const at = (s: ReturnType<typeof setup>, ids: readonly string[]) =>
  ids.map(id => {
    const i = s.slide().find(x => x.id === id) as { x: number; y: number }
    return [i.x, i.y]
  })

test("揃える: 6 つとも、選んだ物の全体の外枠に合わせ、その軸だけ動かす", () => {
  const cases = [
    // 全体の外枠は x 10〜120・y 0〜200
    [
      "left",
      [
        [10, 0],
        [10, 100],
      ],
    ],
    [
      "center",
      [
        [15, 0],
        [30, 100],
      ],
    ],
    [
      "right",
      [
        [20, 0],
        [50, 100],
      ],
    ],
    [
      "top",
      [
        [10, 0],
        [50, 0],
      ],
    ],
    [
      "middle",
      [
        [10, 75],
        [50, 50],
      ],
    ],
    [
      "bottom",
      [
        [10, 150],
        [50, 100],
      ],
    ],
  ] as const
  for (const [align, want] of cases) {
    const s = setup()
    const ids = [place(s, 10, 0, 100, 50), place(s, 50, 100, 70, 100)]
    expect(s.perform(SLIDE_ALIGN.id, { items: ids, align }, { page: s.page }).ok).toBe(true)
    expect(at(s, ids)).toEqual(want.map(p => [...p]))
  }
})

test("回した物は、回したあとの外枠で揃える（動くのは左上だけで、角度と大きさはそのまま）", () => {
  const s = setup()
  // 100 × 20 を 90 度回すと、外枠は中心 (150, 110) の 20 × 100、左は 140
  const turned = place(s, 100, 100, 100, 20, 90)
  const other = place(s, 0, 0, 50, 50)
  expect(s.perform(SLIDE_ALIGN.id, { items: [turned, other], align: "left" }, { page: s.page }).ok).toBe(true)
  // 全体の左は other の 0。turned の外枠の左 140 を 0 に寄せるので、x は 100 - 140
  expect(at(s, [turned, other])).toEqual([
    [-40, 100],
    [0, 0],
  ])
  const t = s.slide().find(x => x.id === turned) as { w: number; h: number; props: { rotation: number } }
  expect([t.w, t.h, t.props.rotation]).toEqual([100, 20, 90])
})

test("紙に揃える: 1 つでもよく、紙の左上・右下に寄せる", () => {
  const s = setup()
  const id = place(s, 30, 40, 100, 50)
  expect(s.perform(SLIDE_ALIGN.id, { items: [id], align: "left", to: "paper" }, { page: s.page }).ok).toBe(true)
  expect(s.perform(SLIDE_ALIGN.id, { items: [id], align: "top", to: "paper" }, { page: s.page }).ok).toBe(true)
  expect(at(s, [id])).toEqual([[0, 0]])
  // 紙の外に置いた物も、紙（可変でないページの紙は 1 枚）に寄せる
  const far = place(s, -500, -500, 10, 10)
  expect(s.perform(SLIDE_ALIGN.id, { items: [far], align: "left", to: "paper" }, { page: s.page }).ok).toBe(true)
  expect(at(s, [far])).toEqual([[0, -500]])
})

test("スクラップの箱（大きさを項目で決める形）も、描く大きさで揃える", () => {
  const s = setup()
  const scrap = { page: "p-other", area: { x: 0, y: 0, w: 400, h: 200 }, scale: 0.5 }
  const placed = s.perform(SLIDE_PLACE.id, { item: SCRAP_BOX, at: { x: 0, y: 0 }, props: scrap }, { page: s.page })
  const box = (placed.result as { item: string }).item
  const other = place(s, 300, 0, 100, 40)
  // 箱の描く大きさは 200 × 100。右を揃えると、全体の右 400 に箱の右を合わせて x は 200
  expect(s.perform(SLIDE_ALIGN.id, { items: [box, other], align: "right" }, { page: s.page }).ok).toBe(true)
  expect(at(s, [box, other])).toEqual([
    [200, 0],
    [300, 0],
  ])
})

test("同じ間隔で並べる: 両端は動かさず、大きさの違う物の間の空きを等しくする", () => {
  const s = setup()
  // 0〜100、30〜50、300〜400: 間の空きは (300 - 100 - 20) / 2 = 90
  const ids = [place(s, 300, 0, 100, 10), place(s, 0, 0, 100, 10), place(s, 30, 50, 20, 10)]
  expect(s.perform(SLIDE_DISTRIBUTE.id, { items: ids, direction: "horizontal" }, { page: s.page }).ok).toBe(true)
  expect(at(s, ids)).toEqual([
    [300, 0],
    [0, 0],
    [190, 50],
  ])
})

test("決めた空きで並べる: 最初の物は動かさず、同じ所の物は渡した順に並べる", () => {
  const s = setup()
  const ids = [place(s, 50, 10, 40, 40), place(s, 50, 10, 60, 40), place(s, 50, 10, 20, 40)]
  expect(s.perform(SLIDE_SPACE.id, { items: ids, direction: "vertical", gap: 24 }, { page: s.page }).ok).toBe(true)
  expect(at(s, ids)).toEqual([
    [50, 10],
    [50, 74],
    [50, 138],
  ])
})

test("断る: 同じ id が 2 度・slide に無い id・数が足りない。何も動かないときは、断らずに何も変えない", () => {
  const s = setup()
  const a = place(s, 0, 0, 10, 10)
  const b = place(s, 0, 20, 10, 10)
  const on = { page: s.page }
  const refusals = [
    [SLIDE_ALIGN.id, { items: [a, a], align: "left" }],
    [SLIDE_ALIGN.id, { items: [a, "nothing"], align: "left" }],
    [SLIDE_ALIGN.id, { items: [a], align: "left" }],
    [SLIDE_DISTRIBUTE.id, { items: [a, b], direction: "vertical" }],
    [SLIDE_SPACE.id, { items: [a, b], direction: "vertical", gap: -1 }],
  ] as const
  for (const [id, args] of refusals) expect([id, s.perform(id, args, on).ok]).toEqual([id, false])
  const before = s.slide()
  expect(s.perform(SLIDE_ALIGN.id, { items: [a, b], align: "left" }, on).ok).toBe(true)
  expect(s.perform(SLIDE_SPACE.id, { items: [a, b], direction: "vertical", gap: 10 }, on).ok).toBe(true)
  expect(s.slide()).toBe(before)
  expect(at(s, [a, b])).toEqual([
    [0, 0],
    [0, 20],
  ])
})

test("バーのコマンド: 選んでいる slide の物を渡して揃え・等間隔に並べる。等間隔は 3 つ以上選んだときだけ", () => {
  const rect = (id: string, x: number, y: number) => ({ id, item: RECTANGLE, x, y, w: 100, h: 50, props: {} })
  const store = newStore({
    books: [
      testBook("b1", "スライド", [
        testBinder(
          "b1-slides",
          "スライド",
          SLIDE,
          withSlide(testPage(SLIDE, "p1", { title: "1" }), [rect("a", 10, 0), rect("b", 40, 100), rect("c", 300, 200)]),
        ),
      ]),
    ],
  })
  const command = (id: string, args: object) =>
    (store.actions.command as (stage: string, id: string, ...args: unknown[]) => boolean)(
      "s1",
      `@matomezu/slide:${id}`,
      args,
    )
  const lefts = () =>
    (pagesOf(store.state.getState().books.b1!)[0]!.slide as unknown as { id: string; x: number }[]).map(s => [
      s.id,
      s.x,
    ])
  store.actions.select("s1", ["a", "b"])
  expect(command("slide-distribute", { direction: "vertical" })).toBe(false)
  expect(command("slide-align", { align: "left" })).toBe(true)
  expect(lefts()).toEqual([
    ["a", 10],
    ["b", 10],
    ["c", 300],
  ])
  // a は 10〜110、c は 300 から: 間の空きは (300 - 110 - 100) / 2 = 45
  store.actions.select("s1", ["a", "b", "c"])
  expect(command("slide-distribute", { direction: "horizontal" })).toBe(true)
  expect(lefts()).toEqual([
    ["a", 10],
    ["b", 155],
    ["c", 300],
  ])
  // 揃える先を紙にすると、紙の左（0）に揃える
  expect(command("slide-align", { align: "left", to: "paper" })).toBe(true)
  expect(lefts().map(([, x]) => x)).toEqual([0, 0, 0])
})

test("可変ページで紙に揃えるときは、全体の外枠の中心がある印刷区画に揃え、ページの印刷区画から外れていれば端の区画に揃える", () => {
  const { state, actions } = newStore()
  const done = actions.perform(
    "@matomezu/base:page-add",
    { type: "@matomezu/drawing:drawing", title: "p", grows: "right" },
    {
      book: "b1",
    },
  ) as { ok: boolean; result?: { page: string } }
  const page = done.result?.page as string
  const now = () => pagesOf(state.getState().books.b1!).find(p => p.id === page) as never
  const paper = paperSize(CORE_CATALOG, now())
  // 箱を 2 つ目の印刷区画に置き、印刷区画を横に 2 つにする（slide の形は数えない）
  const placed = actions.perform(
    "@matomezu/paper:item-place",
    { item: "@matomezu/box:shape-nest-box", at: { x: paper.w + 50, y: 50 } },
    { page },
  )
  expect(placed.ok).toBe(true)
  const put = (x: number) =>
    (
      actions.perform(SLIDE_PLACE.id, { item: RECTANGLE, at: { x, y: 300 }, w: 100, h: 50, props: {} }, { page }) as {
        result?: { item: string }
      }
    ).result?.item as string
  const xOf = (id: string) => (now() as { slide: { id: string; x: number }[] }).slide.find(s => s.id === id)!.x
  const inSecond = [put(paper.w + 100), put(paper.w + 300)]
  expect(actions.perform(SLIDE_ALIGN.id, { items: inSecond, align: "left", to: "paper" }, { page }).ok).toBe(true)
  expect(inSecond.map(xOf)).toEqual([paper.w, paper.w])
  const far = put(paper.w * 5)
  expect(actions.perform(SLIDE_ALIGN.id, { items: [far], align: "left", to: "paper" }, { page }).ok).toBe(true)
  expect(xOf(far)).toBe(paper.w)
})
