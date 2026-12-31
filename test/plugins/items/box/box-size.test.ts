// 箱の大きさと見た目の項目: 中身はブロックの並び（並べ方と切り方は base の blocks.test.ts）。箱は枠と余白の足し算と、縦の位置を持つ
import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { shapesOf } from "../../../../web/src/core/placed"
import type { Book } from "../../../../web/src/core/schema/book"
import { screenOf } from "../../../../web/src/core/window"
import { resolveTokens } from "../../../../web/src/plugins/base/book-look/tokens"
import { blocksLayout, blocksPlaceWidth } from "../../../../web/src/plugins/base/text/blocks"
import { BOX_TOKENS } from "../../../../web/src/plugins/items/box/box"
import {
  BOX_LOOK,
  BOX_MIN,
  boxLayout,
  boxPartRects,
  boxShownLines,
  boxTextArea,
  boxTruncated,
  placedHeight,
  placedWidth,
  textInsets,
  vAlignOf,
} from "../../../../web/src/plugins/items/box/size"
import { blocksOf, placeBox } from "../../../boxes"
import { type newStore, sizedStore } from "../../../support"

const page = (store: ReturnType<typeof newStore>) => pagesOf(store.state.getState().books.b1 as Book)[0]!
const items = (store: ReturnType<typeof newStore>) => shapesOf(page(store))
const PAD_X = 2 * (BOX_LOOK.border + BOX_LOOK.padX) // 左右の枠と余白
const PAD_Y = 2 * (BOX_LOOK.border + BOX_LOOK.padY) // 上下の枠と余白
const LONG = "あ".repeat(100)

const ready = () => sizedStore()
const place = (
  store: ReturnType<typeof newStore>,
  props: Record<string, unknown>,
  at = { x: 100, y: 100 },
  size: { w?: number; h?: number } = {},
) => placeBox(store, { at, props, ...size }, "", { page: "p1" })

test("ブロックは箱の枠と余白の内側に収める。一番低い高さは 1 行ぶん", () => {
  expect(boxTextArea({ w: 160, h: 100 })).toEqual({ inner: 160 - PAD_X, least: BOX_MIN.w - PAD_X, maxH: 100 - PAD_Y })
  expect(BOX_MIN.h).toBe(PAD_Y + BOX_LOOK.line)
})

test("置いたときの高さは、ブロックが全部見える高さ（一番低くて 64）", () => {
  expect(placedHeight([], 160)).toBe(64)
  expect(placedHeight(blocksOf("a", "短い"), 160)).toBe(64)
  const blocks = blocksOf("a", "見出し", LONG)
  expect(placedHeight(blocks, 160)).toBe(PAD_Y + blocksLayout(blocks, 160 - PAD_X, BOX_MIN.w - PAD_X).height)
})

test("置いたときの幅は、最初のブロックの最初の行が 20 字まで見える幅で、一番狭くて 64", () => {
  expect(placedWidth([])).toBe(64)
  expect(placedWidth(blocksOf("a", "短"))).toBe(64)
  const long = blocksOf("a", "あ".repeat(30))
  expect(placedWidth(long)).toBe(blocksPlaceWidth(long) + PAD_X)
})

test("空の箱を置くと、幅と高さをデータに書く。幅と高さを渡せばその大きさで置き、一番小さい大きさより小さければ置かない", () => {
  const store = ready()
  expect(place(store, {}).ok).toBe(true)
  expect(items(store)[0]).toMatchObject({ w: 64, h: 64 })
  expect(place(store, {}, { x: 400, y: 100 }, { w: 240, h: 100 }).ok).toBe(true)
  expect(items(store)[1]).toMatchObject({ w: 240, h: 100 })
  expect(place(store, {}, { x: 100, y: 400 }, { w: 40 }).ok).toBe(false)
  expect(place(store, {}, { x: 100, y: 400 }, { h: 10 }).ok).toBe(false)
  expect(place(store, { caption: "無い項目" }, { x: 100, y: 600 }).ok).toBe(false)
})

test("@matomezu/paper:item-resize で渡した値だけを変える。x・y を渡せば左上も動く。小さすぎる・紙の外へ出る大きさは断る", () => {
  const store = ready()
  placeBox(store, { at: { x: 100, y: 100 } }, "本文", { page: "p1" })
  const resize = (args: { w?: number; h?: number; x?: number; y?: number }) =>
    store.actions.perform("@matomezu/paper:item-resize", { item: "n1", ...args }, { page: "p1" })
  expect(resize({ w: 300 }).ok).toBe(true)
  expect(items(store)[0]).toMatchObject({ x: 100, y: 100, w: 300, h: 64 })
  expect(resize({ h: 200, y: 50 }).ok).toBe(true)
  expect(items(store)[0]).toMatchObject({ x: 100, y: 50, w: 300, h: 200 })
  expect(resize({ w: BOX_MIN.w - 1 }).ok).toBe(false)
  expect(resize({ h: BOX_MIN.h - 1 }).ok).toBe(false)
  expect(resize({ h: 2000 }).ok).toBe(false)
  expect(items(store)[0]).toMatchObject({ w: 300, h: 200 })
})

test("画面から辺をつかんで大きさを変える: 辺はその辺だけ、角は 2 つの辺が動き、一番小さい大きさで止まる", () => {
  const store = ready()
  placeBox(store, { at: { x: 100, y: 100 } }, "本文", { page: "p1" })
  const zoom = screenOf(store.state.getState().window).stages[0]!.zoom
  const drag = (edges: object, x: number, y: number) =>
    store.actions.command("s1", "@matomezu/paper:paper-resize", { item: "n1", edges, by: { x: x * zoom, y: y * zoom } })
  drag({ x: "right" }, 40, 30)
  expect(items(store)[0]).toMatchObject({ x: 100, y: 100, w: 104, h: 64 })
  drag({ y: "bottom" }, 30, 36)
  expect(items(store)[0]).toMatchObject({ w: 104, h: 100 })
  drag({ x: "left", y: "top" }, -20, -10)
  expect(items(store)[0]).toMatchObject({ x: 80, y: 90, w: 124, h: 110 })
  drag({ y: "top" }, 0, 1000)
  expect(items(store)[0]).toMatchObject({ y: 200 - BOX_MIN.h, h: BOX_MIN.h })
})

test("比を保って角を引くと、幅と高さの比のまま変わる。辺は、比を保たずその辺だけが動く", () => {
  const store = ready()
  placeBox(store, { at: { x: 100, y: 100 } }, "本文", { page: "p1" })
  const zoom = screenOf(store.state.getState().window).stages[0]!.zoom
  const drag = (edges: object, x: number, y: number) =>
    store.actions.command("s1", "@matomezu/paper:paper-resize", {
      item: "n1",
      edges,
      by: { x: x * zoom, y: y * zoom },
      ratio: true,
    })
  const was = items(store)[0] as { w: number; h: number }
  drag({ x: "right", y: "bottom" }, 3, was.h)
  expect(items(store)[0]).toMatchObject({ x: 100, y: 100, w: was.w * 2, h: was.h * 2 })
  drag({ x: "right" }, 40, 30)
  expect(items(store)[0]).toMatchObject({ x: 100, y: 100, w: was.w * 2 + 40, h: was.h * 2 })
})

test("箱にテーマを当てられる。表に無いテーマと、ページのタイプが使えないテーマは断る。テーマの箱のテーマキーは、宣言の値かテーマの上書きで決まる", () => {
  const store = ready()
  expect(place(store, { theme: "@matomezu/base:sticky" }).ok).toBe(true)
  expect(items(store)[0]!.props).toMatchObject({ theme: "@matomezu/base:sticky" })
  expect(place(store, { theme: "nope" }, { x: 400, y: 100 }).ok).toBe(false)
  // 文書のテーマタイプのテーマは、図のブックの箱には当てられない
  expect(place(store, { theme: "@matomezu/markdown:github-like" }, { x: 400, y: 100 }).ok).toBe(false)
  const update = (props: Record<string, unknown>) =>
    store.actions.perform("@matomezu/paper:item-update", { item: "n1", props }, { page: "p1" })
  expect(update({ theme: "@matomezu/base:simple" }).ok).toBe(true)
  expect(update({ theme: "nope" }).ok).toBe(false)
  expect(update({ theme: null }).ok).toBe(true)
  expect("theme" in items(store)[0]!.props).toBe(false)
  const tokens = (theme: string) => resolveTokens(store.catalog.core, theme, BOX_TOKENS)
  expect(tokens("@matomezu/base:standard")["@matomezu/box:box-radius"]).toEqual({ light: "8px", dark: "8px" })
  expect(tokens("@matomezu/base:standard")["@matomezu/box:box-fold"]).toEqual({ light: "0px", dark: "0px" })
  expect(tokens("@matomezu/base:sticky")["@matomezu/box:box-fill"]).toEqual({ light: "#fff3a6", dark: "#fff3a6" })
  expect(tokens("@matomezu/base:sticky")["@matomezu/box:box-fold"]).toEqual({ light: "12px", dark: "12px" })
  expect(tokens("@matomezu/base:simple")["@matomezu/box:box-line"]).toEqual({ light: "#262626", dark: "#262626" })
})

test("ダイアログの下書きは開いているダイアログが持ち、閉じると消える。データは変えない", () => {
  const store = ready()
  place(store, {})
  store.actions.previewDialog({ outermost: "b1", item: "n1", props: { theme: "@matomezu/base:sticky" } })
  expect(store.state.getState().dialog).toBeNull()
  store.actions.command("s1", "@matomezu/paper:paper-edit", { item: "n1" })
  store.actions.previewDialog({ outermost: "b1", item: "n1", props: { theme: "@matomezu/base:sticky" } })
  expect(store.state.getState().dialog?.preview).toEqual({
    outermost: "b1",
    item: "n1",
    props: { theme: "@matomezu/base:sticky" },
  })
  expect("theme" in items(store)[0]!.props).toBe(false)
  store.actions.closeDialog()
  expect(store.state.getState().dialog).toBeNull()
})

test("縦の位置は書いていなければ自動（ブロックが 1 つまでで子も無ければ真ん中、ほかは上）。子がある間は真ん中を上として描く", () => {
  expect(vAlignOf(undefined, [], false)).toBe("middle")
  expect(vAlignOf(undefined, blocksOf("a", LONG), false)).toBe("middle")
  expect(vAlignOf(undefined, blocksOf("a", "見出し", "本文"), false)).toBe("top")
  expect(vAlignOf(undefined, [], true)).toBe("top")
  expect(vAlignOf("bottom", blocksOf("a", "見出し", "本文"), false)).toBe("bottom")
  expect(vAlignOf("middle", [], true)).toBe("top")
  expect(vAlignOf("bottom", [], true)).toBe("bottom")
})

test("ページのタイプが使えないテーマが残った箱も、テーマに触れない直しはでき、残ったテーマはデータに残る。そのテーマを渡して直すのは断る", () => {
  const first = ready()
  expect(place(first, { theme: "@matomezu/base:sticky" }).ok).toBe(true)
  // 図のブックが使えないテーマが残ったブックを読み込む（テーマタイプが後で変わったときなど）
  const books = JSON.parse(JSON.stringify(first.state.getState().books))
  books.b1.lineup[0].items[0].props.theme = "@matomezu/markdown:github-like"
  const store = sizedStore({ books: Object.values(books) })
  const update = (props: Record<string, unknown>) =>
    store.actions.perform("@matomezu/paper:item-update", { item: "n1", props }, { page: "p1" })
  expect(update({ color: "#336699" }).ok).toBe(true)
  expect(items(store)[0]!.props).toMatchObject({ color: "#336699", theme: "@matomezu/markdown:github-like" })
  expect(update({ theme: "@matomezu/markdown:github-like" }).ok).toBe(false)
  expect(update({ theme: null }).ok).toBe(true)
})

test("上下の並びごとに区切り線を置き、文字の位置・切れ・表示行が一致する", () => {
  const [a, b, c, d] = blocksOf("b", "a", "b", "c", "d")
  const blocks = [a!, { ...b!, vAlign: "bottom" as const }, c!, { ...d!, vAlign: "bottom" as const }]
  const props = { textPadding: "compact" as const, vAlign: "middle" as const }
  expect(vAlignOf("middle", blocks, false)).toBe("top")
  const size = { w: 120, h: 160 }
  const { inner, least, maxH } = boxTextArea(size, props)
  const layout = boxLayout(blocks, inner, least, maxH, props)
  expect(layout.rules).toHaveLength(2)
  expect(boxShownLines(blocks, size, props).map(line => line.part)).toEqual(layout.blocks.map(b => b.id))
  expect(layout.blocks.map(b => b.id)).toEqual([a!.id, c!.id, b!.id, d!.id])
  const rects = boxPartRects(blocks, size, "top", props)
  expect(rects[0]!.rect).toMatchObject({ x: 5, y: 3 })
  expect(rects.at(-1)!.rect.y).toBe(size.h - 3 - BOX_LOOK.line)
  const pair = blocks.slice(0, 2)
  const exact = { w: 120, h: 6 + 2 * BOX_LOOK.line }
  expect(boxShownLines(pair, exact, props)).toHaveLength(2)
  expect(boxTruncated(pair, exact, props).parts).toEqual([])
  const small = { w: 120, h: 28 }
  expect(boxTruncated(blocks, small, props).parts).toEqual([c!.id, b!.id, d!.id])
  expect(boxShownLines(blocks, small, props).map(l => l.part)).toEqual([a!.id])
  expect(textInsets({ ...props, fillMode: "outline", outlineWidth: 4 })).toEqual({ x: 5, y: 5 })
})

test("絵がある内包ボックスは上の文字だけを右へ寄せ、下の文字には幅を残す", () => {
  const [a, b] = blocksOf("a", "VPC", "172.16.0.0/16")
  const blocks = [
    { ...a!, align: "left" as const },
    { ...b!, vAlign: "bottom" as const },
  ]
  const size = { w: 200, h: 120 }
  for (const textPadding of ["standard", "compact"] as const) {
    const plain = boxPartRects(blocks, size, "top", { textPadding })
    const icon = boxPartRects(blocks, size, "top", { textPadding, icon: "@matomezu/aws-icons:vpc" })
    expect(icon[0]!.rect.x).toBe(plain[0]!.rect.x + 24)
    expect(icon[1]).toEqual(plain[1])
    const props = { textPadding, icon: "@matomezu/aws-icons:vpc" }
    const upper = boxTextArea(size, props, blocks[0])
    const lower = boxTextArea(size, props, blocks[1])
    expect(lower).toEqual(boxTextArea(size, { textPadding }))
    expect(upper.inner).toBe(lower.inner - 24)
    expect(upper.least).toBe(lower.least - 24)
  }
})
