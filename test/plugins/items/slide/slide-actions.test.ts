// スライドのページ: ページの slide にアイテムを置く・動かす・大きさを変える・項目を変える・重ねを変える・消す（plugins/items/slide）

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { HOME_ID } from "../../../../web/src/core/folders"
import { NO_PAPER } from "../../../../web/src/core/stage"
import type { PlacedShape } from "../../../../web/src/plugin-api"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../../../web/src/plugins"
import { createBookIn, slideAiTruncated } from "../../../../web/src/plugins/base"
import {
  SLIDE_ALIGN,
  SLIDE_MOVE,
  SLIDE_PLACE,
  SLIDE_REMOVE,
  SLIDE_REORDER,
  SLIDE_RESIZE,
  SLIDE_UPDATE,
} from "../../../../web/src/plugins/items/slide/actions"
import { SLIDE_DROP, SLIDE_RESHAPE, SLIDE_SET, SLIDE_SET_BOX } from "../../../../web/src/plugins/items/slide/commands"
import { shownShapes } from "../../../../web/src/plugins/items/slide/layer"
import { calloutLook } from "../../../../web/src/plugins/items/slide/props"
import { textFitSize } from "../../../../web/src/plugins/items/slide/text-fit"
import { createMatomezu } from "../../../../web/src/store/create"
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../../../lineup"
import { newStore, sequence } from "../../../support"

const TEXT = "@matomezu/slide:slide-text"
const CALLOUT = "@matomezu/slide:slide-callout"
const ELLIPSE = "@matomezu/slide:slide-ellipse"
const RECTANGLE = "@matomezu/slide:slide-rectangle"
const LINE = "@matomezu/slide:slide-line"
const CURVE = "@matomezu/slide:slide-curve"

// 何も置いていないスライドのページ p1 を、バインダ 1 つに入れたブック b1
const slideBook = () =>
  testBook("b1", "スライド", [
    testBinder(
      "b1-slides",
      "スライド",
      SLIDE,
      withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), []),
    ),
  ])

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
  return {
    perform,
    page,
    slide: () => slide()?.slide ?? [],
    catalog: instance.catalog.core,
    pageNow: () => slide() as never,
  }
}

test("置いた物は書いたとおりの位置に残り、押し合わず、紙の外でもよい", () => {
  const s = setup()
  expect(
    s.perform(SLIDE_PLACE.id, { item: TEXT, at: { x: 10, y: 20 }, props: { text: "a" } }, { page: s.page }).ok,
  ).toBe(true)
  // 重なる位置と、紙の外（負の位置）にも置け、先に置いた物は動かない
  expect(
    s.perform(SLIDE_PLACE.id, { item: ELLIPSE, at: { x: 12, y: 22 }, w: 200, h: 100, props: {} }, { page: s.page }).ok,
  ).toBe(true)
  expect(s.perform(SLIDE_PLACE.id, { item: LINE, at: { x: -50, y: -50 }, props: {} }, { page: s.page }).ok).toBe(true)
  expect(s.perform(SLIDE_PLACE.id, { item: RECTANGLE, at: { x: 30, y: 40 }, props: {} }, { page: s.page }).ok).toBe(
    true,
  )
  expect(
    s.perform(
      SLIDE_PLACE.id,
      {
        item: CURVE,
        at: { x: 50, y: 60 },
        w: 200,
        h: 100,
        props: {
          points: [
            { x: 0, y: 0, kind: "corner" },
            { x: 1, y: 1, kind: "corner" },
          ],
        },
      },
      { page: s.page },
    ).ok,
  ).toBe(true)
  expect(s.slide().map(i => [i.item, i.x, i.y])).toEqual([
    [TEXT, 10, 20],
    [ELLIPSE, 12, 22],
    [LINE, -50, -50],
    [RECTANGLE, 30, 40],
    [CURVE, 50, 60],
  ])
  // ブックの物（箱）は置けない
  expect(
    s.perform("@matomezu/paper:item-place", { item: "@matomezu/box:shape-box", at: { x: 0, y: 0 } }, { page: s.page })
      .ok,
  ).toBe(false)
})

test("大きさ: 書いた方だけ変わり、withContent なら文字の大きさも幅の倍率で変わる。最小より小さくはできない", () => {
  const s = setup()
  s.perform(SLIDE_PLACE.id, { item: TEXT, w: 200, h: 100, props: { text: "a", fontSize: 20 } }, { page: s.page })
  const id = s.slide()[0]?.id as string
  const prop = (k: string) => (s.slide()[0] as { props: Record<string, unknown> }).props[k]
  const box = () => s.slide()[0] as { w: number; h: number }
  // 幅だけ書けば、高さは今のまま
  expect(s.perform(SLIDE_RESIZE.id, { item: id, w: 300 }, { page: s.page }).ok).toBe(true)
  expect([box().w, box().h]).toEqual([300, 100])
  // 幅と高さを書き、withContent なら文字の大きさも幅の倍率で変わる
  expect(s.perform(SLIDE_RESIZE.id, { item: id, w: 600, h: 300, withContent: true }, { page: s.page }).ok).toBe(true)
  expect([box().w, box().h]).toEqual([600, 300])
  expect(prop("fontSize")).toBe(40)
  // 最小より小さくはできない
  expect(s.perform(SLIDE_RESIZE.id, { item: id, w: 1, h: 1 }, { page: s.page }).ok).toBe(false)
})

test("項目: 角度を書き、null で消せる。形に合わない項目は断る。動かす・重ねを変える・消す", () => {
  const s = setup()
  s.perform(
    SLIDE_PLACE.id,
    {
      item: LINE,
      props: { from: { x: 0, y: 0 }, to: { x: 1, y: 1 } },
    },
    { page: s.page },
  )
  s.perform(SLIDE_PLACE.id, { item: ELLIPSE, props: {} }, { page: s.page })
  const [a, b] = s.slide().map(i => i.id as string) as [string, string]
  expect(s.perform(SLIDE_UPDATE.id, { item: a, props: { rotation: 45 } }, { page: s.page }).ok).toBe(true)
  expect((s.slide()[0] as { props: { rotation?: number } }).props.rotation).toBe(45)
  expect(s.perform(SLIDE_UPDATE.id, { item: a, props: { rotation: null } }, { page: s.page }).ok).toBe(true)
  expect((s.slide()[0] as { props: { rotation?: number } }).props.rotation).toBeUndefined()
  expect(s.perform(SLIDE_UPDATE.id, { item: a, props: { to: { x: 2, y: 0 } } }, { page: s.page }).ok).toBe(false)
  expect(s.perform(SLIDE_MOVE.id, { item: a, at: { x: -5, y: 7 } }, { page: s.page }).ok).toBe(true)
  expect(s.perform(SLIDE_REORDER.id, { item: a, to: "front" }, { page: s.page }).ok).toBe(true)
  expect(s.slide().map(i => i.id)).toEqual([b, a])
  expect(s.perform(SLIDE_REMOVE.id, { item: b }, { page: s.page }).ok).toBe(true)
  expect(s.slide().map(i => i.id)).toEqual([a])
})

test("文字枠を置いて続けて打った文字は、置いた画面の履歴の段にまとまり、元に戻すは 1 回で文字枠ごと消える", async () => {
  const store = newStore({
    books: [slideBook()],
  })
  const state = () => pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []
  const put = store.actions.perform(
    SLIDE_PLACE.id,
    { item: TEXT, at: { x: 10, y: 10 }, props: { text: "" } },
    { page: "p1" },
  )
  expect(put.ok).toBe(true)
  await Promise.resolve()
  const id = state()[0]!.id
  store.actions.continueStep("b1")
  store.actions.perform(SLIDE_UPDATE.id, { item: id, props: { text: "書いた" } }, { page: "p1" })
  await Promise.resolve()
  expect(store.state.getState().history.b1?.undo).toHaveLength(1)
  store.actions.command("s1", "@matomezu/base:undo")
  expect(state()).toEqual([])
})

test("続けている画面の履歴の段には、コマンド（slide-set）が行うアクションも足され、元に戻すは 1 回で最初の値に戻る", async () => {
  const store = newStore({
    books: [slideBook()],
  })
  const slide = () =>
    (pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []) as unknown as {
      id: string
      props: { width?: number }
    }[]
  store.actions.perform(
    SLIDE_PLACE.id,
    { item: "@matomezu/slide:slide-ellipse", at: { x: 10, y: 10 }, props: {} },
    { page: "p1" },
  )
  await Promise.resolve()
  const id = slide()[0]!.id
  store.actions.command("s1", SLIDE_SET.id, { items: [id], props: { width: 5 } })
  await Promise.resolve()
  store.actions.continueStep("b1")
  store.actions.command("s1", SLIDE_SET.id, { items: [id], props: { width: 6 } })
  await Promise.resolve()
  expect(slide()[0]?.props.width).toBe(6)
  expect(store.state.getState().history.b1?.undo).toHaveLength(2) // 置いた段と、太さの段（5 と 6 は 1 段）
  store.actions.command("s1", "@matomezu/base:undo")
  expect(slide()[0]?.props.width).toBeUndefined()
})

test("コマンド slide-set-box は、選んだ文字枠ごとに箱を変え、字が紙の上で動かないよう枠を余白の分だけ外へ広げる。外すと元の枠に戻り、付け直すと同じ余白になる。元に戻すは 1 回", async () => {
  const store = newStore({ books: [slideBook()] })
  type Frame = { id: string; x: number; y: number; w: number; h: number; props: Record<string, unknown> }
  const slide = () => (pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []) as unknown as Frame[]
  const frames = () => slide().map(({ x, y, w, h }) => ({ x, y, w, h }))
  store.actions.perform(
    SLIDE_PLACE.id,
    { item: TEXT, at: { x: 50, y: 60 }, w: 200, h: 40, props: { text: "a", rotation: 30 } },
    { page: "p1" },
  )
  store.actions.perform(
    SLIDE_PLACE.id,
    { item: TEXT, at: { x: 50, y: 160 }, w: 200, h: 90, props: { text: "b", box: { fill: "#ffffff" }, pad: 5 } },
    { page: "p1" },
  )
  await Promise.resolve()
  const items = slide().map(s => s.id)
  const before = slide()
  const set = async (patch: Record<string, unknown> | null) => {
    store.actions.command("s1", SLIDE_SET_BOX.id, { items, patch })
    await Promise.resolve()
  }
  // 余白 12 と枠の太さ 1 の分だけ外へ。b は余白 5 と太さ 1 のまま、外形だけが変わる
  await set({ form: "rounded" })
  expect(frames()).toEqual([
    { x: 37, y: 47, w: 226, h: 66 },
    { x: 50, y: 160, w: 200, h: 90 },
  ])
  expect(slide().map(s => s.props.box)).toEqual([{ form: "rounded" }, { fill: "#ffffff", form: "rounded" }])
  store.actions.command("s1", "@matomezu/base:undo")
  expect(slide()).toEqual(before)
  await set({ form: "rounded" })
  const boxed = frames()
  await set(null)
  expect(frames()).toEqual([
    { x: 50, y: 60, w: 200, h: 40 },
    { x: 56, y: 166, w: 188, h: 78 },
  ])
  expect(slide().map(s => [s.props.box, s.props.pad])).toEqual([
    [undefined, 12],
    [undefined, 5],
  ])
  await set({ form: null })
  expect(frames()).toEqual(boxed)
})

test("字より低い箱つきの枠から箱を外しても、字は動かず、枠は字が切れない高さになる", async () => {
  const store = newStore({ books: [slideBook()] })
  const slide = () =>
    (pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []) as unknown as {
      id: string
      x: number
      y: number
      h: number
    }[]
  store.actions.perform(
    SLIDE_PLACE.id,
    { item: TEXT, at: { x: 50, y: 60 }, w: 200, h: 32, props: { text: "a", box: {} } },
    { page: "p1" },
  )
  await Promise.resolve()
  store.actions.command("s1", SLIDE_SET_BOX.id, { items: slide().map(s => s.id), patch: null })
  await Promise.resolve()
  expect(slide()[0]).toMatchObject({ x: 63, y: 73, w: 174, h: 32 })
})

test("下寄せの文字枠から箱を外すと、下の辺を残して枠が縮む", async () => {
  const store = newStore({ books: [slideBook()] })
  const slide = () =>
    (pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []) as unknown as {
      id: string
      y: number
      h: number
    }[]
  store.actions.perform(
    SLIDE_PLACE.id,
    { item: TEXT, at: { x: 50, y: 60 }, w: 200, h: 80, props: { text: "a", box: {}, vAlign: "bottom" } },
    { page: "p1" },
  )
  await Promise.resolve()
  store.actions.command("s1", SLIDE_SET_BOX.id, { items: slide().map(s => s.id), patch: null })
  await Promise.resolve()
  const after = slide()[0]!
  expect(after.y + after.h).toBe(60 + 80 - 13)
})

test("線の点と枠を slide-reshape で一緒に変えると、元に戻すは 1 回で点も枠も戻る", async () => {
  const store = newStore({
    books: [slideBook()],
  })
  type Line = { id: string; x: number; w: number; props: { to?: unknown } }
  const slide = () => (pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []) as unknown as Line[]
  store.actions.perform(SLIDE_PLACE.id, { item: LINE, at: { x: 10, y: 10 }, props: {} }, { page: "p1" })
  await Promise.resolve()
  const placed = slide()[0]!
  const to = { x: 1, y: 0.5 }
  const rect = { x: placed.x, y: 10, w: placed.w * 2, h: 40 }
  store.actions.command("s1", SLIDE_RESHAPE.id, { item: placed.id, rect, withContent: false, props: { to } })
  await Promise.resolve()
  expect(slide()[0]).toMatchObject({ w: placed.w * 2, props: { to } })
  expect(store.state.getState().history.b1?.undo).toHaveLength(2) // 置いた段と、点と枠の段
  store.actions.command("s1", "@matomezu/base:undo")
  expect(slide()[0]).toEqual(placed)
})

test("ロック中のページでは、描画シェイプを動かせず消せない（土台が slide のアイテムの id を変化に入れる）", () => {
  const s = setup()
  s.perform(SLIDE_PLACE.id, { item: TEXT, at: { x: 10, y: 20 }, props: { text: "a" } }, { page: s.page })
  const item = s.slide()[0]?.id as string
  expect(s.perform("@matomezu/base:page-lock", {}, { page: s.page }).ok).toBe(true)
  const denied = { ok: false, reason: "denied", permission: "@matomezu/base:lock" }
  expect(s.perform(SLIDE_MOVE.id, { item, at: { x: 0, y: 0 } }, { page: s.page })).toMatchObject(denied)
  expect(s.perform(SLIDE_REMOVE.id, { item }, { page: s.page })).toMatchObject(denied)
  expect(s.slide()).toHaveLength(1)
  expect(s.perform("@matomezu/base:page-unlock", {}, { page: s.page }).ok).toBe(true)
  expect(s.perform(SLIDE_MOVE.id, { item, at: { x: 0, y: 0 } }, { page: s.page }).ok).toBe(true)
})

const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box"
// スクラップの値（指す先は、書庫に在るページ: そのテストのスライドのページ）
const scrapOn = (page: string) => ({ page, area: { x: 0, y: 0, w: 400, h: 200 }, scale: 0.5 })

test("スクラップボックスも slide に置ける: w・h は受けず書かず（大きさは見る範囲 × 倍率）、大きさを変えると倍率に写して比を保ち、回せない", () => {
  const s = setup()
  const on = { page: s.page }
  const SCRAP = scrapOn(s.page)
  expect(s.perform(SLIDE_PLACE.id, { item: SCRAP_BOX, at: { x: 10, y: 20 }, w: 100, props: SCRAP }, on).ok).toBe(false)
  const placed = s.perform(SLIDE_PLACE.id, { item: SCRAP_BOX, at: { x: 10, y: 20 }, props: SCRAP }, on)
  expect(placed.ok).toBe(true)
  const id = (placed.result as { item: string }).item
  const box = () => s.slide().find(x => x.id === id)!
  expect(box()).toEqual({ id, x: 10, y: 20, item: SCRAP_BOX, props: SCRAP })
  expect(s.perform(SLIDE_RESIZE.id, { item: id, w: 400, h: 999 }, on).ok).toBe(true)
  expect(box()).toEqual({ id, x: 10, y: 20, item: SCRAP_BOX, props: { ...SCRAP, scale: 1 } })
  expect(s.perform(SLIDE_UPDATE.id, { item: id, props: { rotation: 30 } }, on).ok).toBe(false)
  // 倍率の下限は、置いた短い辺が 24px（見る範囲の高さ 200 なら 0.12）
  expect(s.perform(SLIDE_UPDATE.id, { item: id, props: { scale: 0.11 } }, on).ok).toBe(false)
  expect(s.perform(SLIDE_UPDATE.id, { item: id, props: { scale: 0.12 } }, on).ok).toBe(true)
})

test("slide に置けるのは、ページのタイプの slide.allowed のアイテムだけ（項目は、そのアイテムの項目の形で確かめる）", () => {
  const s = setup()
  const on = { page: s.page }
  expect(s.perform(SLIDE_PLACE.id, { item: "@matomezu/box:shape-box", props: {} }, on).ok).toBe(false)
  expect(s.perform(SLIDE_PLACE.id, { item: TEXT, props: { text: 1 } }, on).ok).toBe(false)
  expect(s.perform(SLIDE_PLACE.id, { item: LINE }, on).ok).toBe(true) // 項目が無ければ既定
})

test("落としたか貼ったファイルの置く所が紙の上に無ければ（slide-drop の at が NO_PAPER）、スライドの左上から右へ shift の所に置く", () => {
  const store = newStore({ books: [slideBook()] })
  const ran = store.actions.command("s1", SLIDE_DROP.id, {
    page: "p1",
    item: ELLIPSE as never,
    at: NO_PAPER,
    shift: 30,
    props: {},
  })
  expect(ran).toBe(true)
  const slide = (pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []) as unknown as { x: number; y: number }[]
  expect(slide.map(s => ({ x: s.x, y: s.y }))).toEqual([{ x: 30, y: 0 }])
})

test("文字枠を大きさを書かずに置けば字に寄せ、幅だけ書けばその幅で折り返した高さになる", () => {
  const s = setup()
  const props = { text: "あいうえお かきくけこ", fontSize: 20 }
  const fit = textFitSize(props.text, props, null)
  s.perform(SLIDE_PLACE.id, { item: TEXT, props }, { page: s.page })
  expect(s.slide()[0]).toMatchObject({ w: fit.w, h: fit.h })
  const wrapped = textFitSize(props.text, props, 80)
  s.perform(SLIDE_PLACE.id, { item: TEXT, w: 80, props }, { page: s.page })
  expect(s.slide()[1]).toMatchObject({ w: 80, h: wrapped.h })
  expect(wrapped.h).toBeGreaterThan(fit.h)
})

test("文字枠の字が高さに収まらなければ AI に切れを見せ、添えた大きさの変え方で直すと切れが無くなる", () => {
  const s = setup()
  s.perform(
    SLIDE_PLACE.id,
    { item: TEXT, w: 80, h: 30, props: { text: "あいうえお かきくけこ さしすせそ", fontSize: 20 } },
    { page: s.page },
  )
  const [cut] = slideAiTruncated(s.catalog, s.pageNow())
  const fix = cut?.fixes?.[0]
  expect(fix?.action).toBe(SLIDE_RESIZE.id)
  expect(s.perform(SLIDE_RESIZE.id, fix?.args ?? {}, { page: s.page }).ok).toBe(true)
  expect(slideAiTruncated(s.catalog, s.pageNow())).toEqual([])
})

test("吹き出しは大きさを書かずに置けば、角丸の本体の余白と枠を足して字に寄せ、角のつまみで字の大きさも変わる", () => {
  const s = setup()
  const props = { text: "こんにちは", fontSize: 20 }
  const fit = textFitSize(props.text, calloutLook(props), null)
  expect(s.perform(SLIDE_PLACE.id, { item: CALLOUT, props }, { page: s.page }).ok).toBe(true)
  const placed = s.slide()[0] as { id: string; w: number; h: number }
  expect([placed.w, placed.h]).toEqual([fit.w, fit.h])
  expect(fit.w).toBeGreaterThan(textFitSize(props.text, { fontSize: 20 }, null).w)
  s.perform(SLIDE_RESIZE.id, { item: placed.id, w: placed.w * 2, withContent: true }, { page: s.page })
  expect((s.slide()[0] as { props: { fontSize: number } }).props.fontSize).toBe(40)
})

test("吹き出しの尾の先は割合で書き、項目の範囲の外は断る", () => {
  const s = setup()
  s.perform(SLIDE_PLACE.id, { item: CALLOUT, props: { text: "a" } }, { page: s.page })
  const placed = s.slide()[0] as { id: string }
  expect(
    s.perform(SLIDE_UPDATE.id, { item: placed.id, props: { tail: { x: 1.5, y: -0.5 } } }, { page: s.page }).ok,
  ).toBe(true)
  expect(s.perform(SLIDE_UPDATE.id, { item: placed.id, props: { tail: { x: 2000, y: 0 } } }, { page: s.page }).ok).toBe(
    false,
  )
})

test("尾の先を紙に固定した吹き出しは、動かす・大きさを変える・回す・揃えるで先が紙の上に残り、固定しなければ本体に付いてくる", () => {
  const s = setup()
  const on = { page: s.page }
  const tail = { x: 0.5, y: 2 }
  s.perform(
    SLIDE_PLACE.id,
    { item: CALLOUT, at: { x: 100, y: 100 }, w: 200, h: 100, props: { text: "a", tail, tailFixed: true } },
    on,
  )
  s.perform(SLIDE_PLACE.id, { item: CALLOUT, at: { x: 100, y: 400 }, w: 200, h: 100, props: { text: "b", tail } }, on)
  const [fixed, follows] = s.slide().map(x => (x as { id: string }).id) as [string, string]
  const tailOf = (id: string) =>
    (s.slide().find(x => (x as { id: string }).id === id) as { props: { tail: unknown } }).props.tail
  // 先は紙の (200, 300)
  expect(s.perform(SLIDE_MOVE.id, { item: fixed, at: { x: 150, y: 100 } }, on).ok).toBe(true)
  expect(tailOf(fixed)).toEqual({ x: 0.25, y: 2 })
  expect(s.perform(SLIDE_RESIZE.id, { item: fixed, w: 100, h: 50, at: { x: 150, y: 150 } }, on).ok).toBe(true)
  expect(tailOf(fixed)).toEqual({ x: 0.5, y: 3 })
  expect(s.perform(SLIDE_UPDATE.id, { item: fixed, props: { rotation: 180 } }, on).ok).toBe(true)
  expect(tailOf(fixed)).toEqual({ x: 0.5, y: -2 })
  // 同じ書き込みで先を書けば、書いたまま
  expect(s.perform(SLIDE_UPDATE.id, { item: fixed, props: { rotation: null, tail: { x: 1.5, y: 0.5 } } }, on).ok).toBe(
    true,
  )
  expect(tailOf(fixed)).toEqual({ x: 1.5, y: 0.5 })
  // 遠くへ動かしても断らず、つまみの範囲を越えて紙の点に残る
  expect(s.perform(SLIDE_MOVE.id, { item: fixed, at: { x: -5000, y: 150 } }, on).ok).toBe(true)
  expect(tailOf(fixed)).toEqual({ x: 53, y: 0.5 })
  // 揃える（固定しない方は先の割合が変わらない）
  expect(s.perform(SLIDE_ALIGN.id, { items: [fixed, follows], align: "right" }, on).ok).toBe(true)
  expect(tailOf(fixed)).toEqual({ x: 1, y: 0.5 })
  s.perform(SLIDE_MOVE.id, { item: follows, at: { x: 300, y: 400 } }, on)
  expect(tailOf(follows)).toEqual(tail)
  expect(s.perform(SLIDE_RESIZE.id, { item: follows, w: 300, h: 150, withContent: true }, on).ok).toBe(true)
  expect(tailOf(follows)).toEqual(tail)
})

test("尾の先の固定だけを変えても先は変わらず、ドラッグの途中の描き方も動かしたあとと同じ先になる", () => {
  const s = setup()
  const on = { page: s.page }
  s.perform(
    SLIDE_PLACE.id,
    { item: CALLOUT, at: { x: 100, y: 100 }, w: 200, h: 100, props: { text: "a", tail: { x: 0.5, y: 2 } } },
    on,
  )
  const id = (s.slide()[0] as { id: string }).id
  expect(s.perform(SLIDE_UPDATE.id, { item: id, props: { tailFixed: true } }, on).ok).toBe(true)
  const now = s.slide()[0] as never as PlacedShape
  expect((now.props as { tail: unknown }).tail).toEqual({ x: 0.5, y: 2 })
  const [dragging] = shownShapes(s.catalog, [now], { ids: new Set([id]), by: { x: 50, y: 0 } }, null)
  s.perform(SLIDE_MOVE.id, { item: id, at: { x: 150, y: 100 } }, on)
  expect((dragging as PlacedShape).props).toMatchObject({ tail: { x: 0.25, y: 2 } })
  expect((s.slide()[0] as { props: { tail: unknown } }).props.tail).toEqual({ x: 0.25, y: 2 })
})

test("模様は値の id で選んで置け、機能台帳に無い模様の値は断る（列挙の印）", () => {
  const s = setup()
  const place = (pattern: string) =>
    s.perform(
      SLIDE_PLACE.id,
      { item: "@matomezu/slide:slide-pattern", at: { x: 0, y: 0 }, props: { pattern } },
      { page: s.page },
    )
  expect(place("@matomezu/slide:pattern-waves").ok).toBe(true)
  expect(place("@ex/gone:pattern-x")).toMatchObject({ ok: false, reason: "bad-args" })
  expect(s.slide()).toHaveLength(1)
})

test("模様は置くと最背面の模様の中で一番前に入り、ほかの形は前に積む", () => {
  const s = setup()
  const on = { page: s.page }
  const place = (item: string, pattern?: string) =>
    s.perform(SLIDE_PLACE.id, { item, at: { x: 0, y: 0 }, ...(pattern ? { props: { pattern } } : {}) }, on)
  place(RECTANGLE)
  place("@matomezu/slide:slide-pattern")
  place(ELLIPSE)
  place("@matomezu/slide:slide-pattern", "@matomezu/slide:pattern-waves")
  expect(
    s.slide().map(x => [(x as { item: string }).item, (x as { props: { pattern?: string } }).props.pattern]),
  ).toEqual([
    ["@matomezu/slide:slide-pattern", undefined],
    ["@matomezu/slide:slide-pattern", "@matomezu/slide:pattern-waves"],
    [RECTANGLE, undefined],
    [ELLIPSE, undefined],
  ])
})

test("placing a curve keeps the written fill and end arrow, and closing it drops the end arrow", () => {
  const s = setup()
  expect(
    s.perform(
      SLIDE_PLACE.id,
      {
        item: CURVE,
        at: { x: 10, y: 10 },
        w: 100,
        h: 40,
        props: {
          points: [
            { x: 0, y: 0.5, kind: "corner" },
            { x: 1, y: 0.5, kind: "corner" },
          ],
          fill: "#ffffff",
          endHead: "arrow",
        },
      },
      { page: s.page },
    ).ok,
  ).toBe(true)
  expect((s.slide()[0] as { props: Record<string, unknown> }).props).toMatchObject({
    fill: "#ffffff",
    endHead: "arrow",
  })
  const id = (s.slide()[0] as { id: string }).id
  expect(
    s.perform(SLIDE_UPDATE.id, { item: id, props: { join: "closed", fill: "#ffffff" } }, { page: s.page }).ok,
  ).toBe(true)
  expect((s.slide()[0] as { props: Record<string, unknown> }).props).toMatchObject({ join: "closed", fill: "#ffffff" })
  expect((s.slide()[0] as { props: Record<string, unknown> }).props.endHead).toBeUndefined()
})
