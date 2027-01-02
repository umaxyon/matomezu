// シェイプ（@matomezu/art）: 図面に置け、ピクトは上の真ん中に、キャプションはすぐ下にテキスト最大幅（置いた w）で折り返す。枠は字とピクトに合わせて狭まる

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import type { PlacedShape } from "../../../../web/src/core/placed"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import type { Rect } from "../../../../web/src/plugin-api"
import { placedSize } from "../../../../web/src/plugins/base"
import { ART_LOOK, figureLayout, minWrap } from "../../../../web/src/plugins/base/art/size"
import { panelOf, toolboxOf } from "../../../../web/src/plugins/base/toolbox/toolbox"
import { ARTS, DB, HUMAN, PERSON } from "../../../../web/src/plugins/items/art/art"
import { PICTURES } from "../../../../web/src/plugins/items/art/pictures"
import { figureStretched } from "../../../../web/src/plugins/paper/placing/shown"
import { CORE_CATALOG, sizedStore } from "../../../support"

const ready = () => sizedStore()
type Store = ReturnType<typeof ready>
const book = (store: Store) => store.state.getState().books.b1 as Book
const at = (store: Store, id: string) => shapesOf(pagesOf(book(store))[0]!).find(i => i.id === id)!
const place = (store: Store, item: string, props: Record<string, unknown>) =>
  store.actions.perform(
    "@matomezu/paper:item-place",
    { item, at: { x: 100, y: 100 }, props, crowd: "push" },
    { page: "p1" },
  )
const resize = (store: Store, item: string, size: { w?: number; h?: number; y?: number }) =>
  store.actions.perform("@matomezu/paper:item-resize", { item, ...size }, { page: "p1" })
const update = (store: Store, item: string, props: Record<string, unknown>) =>
  store.actions.perform("@matomezu/paper:item-update", { item, props }, { page: "p1" })

test("図面のツールボックスは箱とリストとデータと注意書きと見出しのボタンで、字を入れる形とクラスの箱・テーブルの箱とどの絵のシェイプと星の段階評価もシェイプパネルに並ぶ", () => {
  expect(toolboxOf(CORE_CATALOG, "@matomezu/drawing:drawing", "items")).toEqual([
    "@matomezu/box:shape-nest-box",
    "@matomezu/list:shape-list",
    "@matomezu/data:shape-data",
    "@matomezu/box:shape-notice",
    "@matomezu/box:shape-heading",
  ])
  expect(panelOf(CORE_CATALOG, "@matomezu/drawing:drawing", "items")).toEqual([
    "@matomezu/shape:shape-rounded",
    "@matomezu/shape:shape-diamond",
    "@matomezu/shape:shape-parallelogram",
    "@matomezu/shape:shape-parallelogram-reversed",
    "@matomezu/shape:shape-trapezoid",
    "@matomezu/shape:shape-trapezoid-reversed",
    "@matomezu/shape:shape-hexagon",
    "@matomezu/shape:shape-circle",
    "@matomezu/class-er:shape-class",
    "@matomezu/class-er:shape-table",
    ...ARTS.map(a => a.item.id),
    "@matomezu/bird:shape-bird",
    "@matomezu/service-icon:shape-service-icon",
    "@matomezu/rating:shape-rating",
  ])
  expect(ARTS.map((a): string => a.name).sort()).toEqual(Object.keys(PICTURES).sort())
})

const sizeAt = (store: Store, id: string) => placedSize(CORE_CATALOG, at(store, id)) as { w: number; h: number }
const layout = (picture: { size: { w: number; h: number } }, caption: string, wrap: number = ART_LOOK.maxW) =>
  figureLayout({ figure: picture.size, wrap, caption, align: "center" })

test("シェイプの大きさは絵と、テキスト最大幅（既定 160px）で折り返したキャプションから決まり、枠は字とピクトに合わせて狭まる", () => {
  const store = ready()
  const person = PICTURES.person
  expect(place(store, PERSON.item.id, { caption: "" }).ok).toBe(true)
  expect(sizeAt(store, "n1")).toEqual({ w: minWrap(person.size), h: 2 * ART_LOOK.padY + person.size.h })
  expect(place(store, DB.item.id, { caption: "とても長い名前のデータベースのキャプション" }).ok).toBe(true)
  const db = sizeAt(store, "n2")
  expect(db).toEqual(layout(PICTURES.db, "とても長い名前のデータベースのキャプション").size)
  expect(db.w).toBeLessThanOrEqual(ART_LOOK.maxW)
  expect(db.h).toBeGreaterThan(2 * ART_LOOK.padY + PICTURES.db.size.h + ART_LOOK.gap + ART_LOOK.line)
})

test("幅を変えるとテキスト最大幅になり（h と y は使わない）、広げても枠は字より広がらない。キャプションを変えると大きさが合う", () => {
  const store = ready()
  const caption = "利用者のブラウザ"
  place(store, PERSON.item.id, { caption })
  const before = at(store, "n1")
  const one = sizeAt(store, "n1")
  expect(resize(store, "n1", { w: 64, h: 300, y: 50 }).ok).toBe(true)
  expect(at(store, "n1")).toMatchObject({ y: before.y, w: 64 })
  const narrow = sizeAt(store, "n1")
  expect(narrow).toEqual(layout(PICTURES.person, caption, 64).size)
  expect(narrow.h).toBeGreaterThan(one.h)
  expect(resize(store, "n1", { w: 400 }).ok).toBe(true)
  expect(sizeAt(store, "n1")).toEqual(one)
  expect(update(store, "n1", { caption: "" }).ok).toBe(true)
  expect(sizeAt(store, "n1").h).toBe(2 * ART_LOOK.padY + PICTURES.person.size.h)
})

test("ピクトの大きさ（figure）を変えると、ピクトは縦と横を別に伸び、枠は絵より狭くならない", () => {
  const store = ready()
  place(store, PERSON.item.id, { caption: "客" })
  expect(update(store, "n1", { figure: { w: 120, h: 30 } }).ok).toBe(true)
  const size = sizeAt(store, "n1")
  expect(size.w).toBe(120 + 2 * ART_LOOK.padX)
  expect(size).toEqual(
    figureLayout({ figure: { w: 120, h: 30 }, wrap: ART_LOOK.maxW, caption: "客", align: "center" }).size,
  )
})

test("大きさを変えるアクションの figureW・figureH はピクトの大きさを変え、枠の真ん中と上を保つ。ピクトの無い形には断る", () => {
  const store = ready()
  place(store, PERSON.item.id, { caption: "お客様" })
  const before = at(store, "n1")
  const was = sizeAt(store, "n1")
  expect(resize(store, "n1", { figureW: 100, figureH: 40 } as never).ok).toBe(true)
  const after = at(store, "n1")
  const size = sizeAt(store, "n1")
  expect(after.props).toMatchObject({ figure: { w: 100, h: 40 } })
  expect(after.x + size.w / 2).toBeCloseTo(before.x + was.w / 2)
  expect(after.y).toBe(before.y)
  expect(size.w).toBe(100 + 2 * ART_LOOK.padX)
  place(store, "@matomezu/box:shape-nest-box", {})
  const refused = resize(store, "n2", { figureW: 100 } as never)
  expect(refused.ok).toBe(false)
})

test("ピクトの角をつかんで動かすと、ピクトの大きさが変わる（幅は両側へ。上の角ならピクトの下の辺を保つ）", () => {
  const store = ready()
  place(store, PERSON.item.id, { caption: "客" })
  const before = at(store, "n1") as PlacedShape
  const fig = (PERSON.item.figureOf!(before as never) as { rect: Rect }).rect
  const after = figureStretched(CORE_CATALOG, before, { x: "right", y: "top", figure: true }, { x: 10, y: -20 })
  expect(after.props).toMatchObject({ figure: { w: fig.w + 20, h: fig.h + 20 } })
  expect(after.y).toBe(before.y - 20)
  const low = figureStretched(CORE_CATALOG, before, { x: "left", y: "bottom", figure: true }, { x: 100, y: -500 })
  expect(low.props).toMatchObject({ figure: { w: ART_LOOK.minFigure, h: ART_LOOK.minFigure } })
  expect(low.y).toBe(before.y)
})

test("向きは、向きを選べる絵（人）だけが受け取り、ほかの絵は断る", () => {
  const store = ready()
  expect(place(store, HUMAN.item.id, { caption: "", facing: "left" }).ok).toBe(true)
  expect(at(store, "n1").props).toEqual({ caption: "", facing: "left" })
  expect(place(store, HUMAN.item.id, { caption: "", facing: "front" }).ok).toBe(false)
  expect(place(store, DB.item.id, { caption: "", facing: "left" }).ok).toBe(false)
})
