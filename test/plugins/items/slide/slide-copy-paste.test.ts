// スライドのコピー・切り取り・貼り付け・複製（plugins/items/slide の clip.ts と commands.ts）。土台の matomezuクリップ置き場とイベントの待ち方は test/plugins/paper/copy-paste.test.ts と test/core/clipboard.test.ts で見る

import { expect, test } from "bun:test"
import { pagesOf } from "../../../../web/src/core/book"
import { NO_WINDOW_CLIP } from "../../../../web/src/core/clipboard"
import { defineMessages } from "../../../../web/src/core/i18n/messages"
import { screenOf } from "../../../../web/src/core/window"
import { CLIPBOARD_KEYS } from "../../../../web/src/host-client/window-io"
import { plainText } from "../../../../web/src/plugins/base"
import { clipAt, type SlideClip, slideClipOfData } from "../../../../web/src/plugins/items/slide/clip"
import { pluginKit } from "../../../../web/src/store/kit"
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../../../lineup"
import { CORE_CATALOG, newStore } from "../../../support"

const TEXT = "@matomezu/slide:slide-text"
const ELLIPSE = "@matomezu/slide:slide-ellipse"

const shape = (id: string, item: string, x: number, y: number, props: object = {}) => ({
  id,
  item,
  x,
  y,
  w: 100,
  h: 50,
  props,
})

// 楕円 a と文字枠 b を置いたスライドのページ p1 を、バインダ 1 つに入れたブック b1
const slideBook = () =>
  testBook("b1", "スライド", [
    testBinder(
      "b1-slides",
      "スライド",
      SLIDE,
      withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
        shape("a", ELLIPSE, 10, 20),
        shape("b", TEXT, 200, 100, { text: "字" }),
      ]),
    ),
  ])

const ready = () => newStore({ books: [slideBook()] })
type Store = ReturnType<typeof ready>
const slide = (store: Store) =>
  (pagesOf(store.state.getState().books.b1!)[0]!.slide ?? []) as unknown as ReturnType<typeof shape>[]
const command = (store: Store, id: string, args?: object) =>
  (store.actions.command as (stage: string, id: string, ...args: unknown[]) => boolean)(
    "s1",
    `@matomezu/slide:${id}`,
    ...(args ? [args] : []),
  )
const windowClip = (store: Store) => {
  const clip = store.state.getState().windowClip
  return clip !== NO_WINDOW_CLIP && clip.kind === "@matomezu/slide:clip" ? (clip.data as SlideClip) : undefined
}
const selection = (store: Store) => screenOf(store.state.getState().window).stages[0]?.selection ?? []
const at = (s: { x: number; y: number }) => ({ x: s.x, y: s.y })
// matomezuクリップ置き場に直に置く（ほかのプラグインの写しや、置けない形が混じった写しを作るため）
const setWindowClip = (store: Store, kind: string, data: unknown) =>
  (store.state as unknown as { setState: (s: object) => void }).setState({ windowClip: { kind, data } })

test("コピーは選んだ物を slide の重ね順で写し、ブックを変えない。選んでいなければ出ない", () => {
  const store = ready()
  expect(command(store, "slide-copy")).toBe(false)
  store.actions.select("s1", ["b", "a"])
  const before = JSON.stringify(slide(store))
  expect(command(store, "slide-copy")).toBe(true)
  expect(windowClip(store)?.shapes.map(s => s.id)).toEqual(["a", "b"])
  expect(JSON.stringify(slide(store))).toBe(before)
})

test("貼る所が無ければ写したときの位置に、同じ物が同じ位置にある間は 16px ずつ右下へずらして貼り、貼った物を選ぶ", () => {
  const store = ready()
  store.actions.select("s1", ["a", "b"])
  command(store, "slide-copy")
  expect(command(store, "slide-paste-at")).toBe(true)
  expect(slide(store).slice(2).map(at)).toEqual([
    { x: 26, y: 36 },
    { x: 216, y: 116 },
  ])
  expect(selection(store)).toEqual(
    slide(store)
      .slice(2)
      .map(s => s.id),
  )
  command(store, "slide-paste-at")
  expect(slide(store).slice(4).map(at)).toEqual([
    { x: 42, y: 52 },
    { x: 232, y: 132 },
  ])
})

test("Ctrl+V（クリップボードのイベントの外）は、受けるレイヤーが無ければ matomezuクリップ置き場の物を写したときの位置に貼る", () => {
  const store = ready()
  store.actions.select("s1", ["a"])
  command(store, "slide-copy")
  expect(command(store, "slide-paste-clipboard")).toBe(true)
  expect(slide(store).slice(2).map(at)).toEqual([{ x: 26, y: 36 }])
})

test("切り取りは消して写し、貼ると同じ位置に同じ項目で戻る", () => {
  const store = ready()
  store.actions.select("s1", ["a", "b"])
  expect(command(store, "slide-cut")).toBe(true)
  expect(slide(store)).toEqual([])
  expect(windowClip(store)?.shapes.map(s => s.id)).toEqual(["a", "b"])
  command(store, "slide-paste-at")
  expect(slide(store).map(at)).toEqual([
    { x: 10, y: 20 },
    { x: 200, y: 100 },
  ])
  expect(slide(store).map(s => s.props)).toEqual([{}, { text: "字" }])
})

test("切り取りの途中の 1 つが断られたら、1 つも消さず、写しも変えない", () => {
  const kit = pluginKit("@ex/keep", defineMessages({ Kept: { en: "Kept", ja: "残す" } }))
  const keep = kit.plugin({
    permissions: [
      kit.definePermission({
        id: "keep",
        title: "Kept",
        aiDescription: "b is kept",
        denies: () => false,
        keeps: c =>
          (c.kind === "page" ? [c.change] : c.kind === "folder" ? c.changes.pages : []).every(
            p => !p.items.includes("b"),
          ),
      }),
    ],
  })
  const store = newStore({ books: [slideBook()], added: [keep] })
  store.actions.select("s1", ["a", "b"])
  expect(command(store, "slide-cut")).toBe(true)
  expect(slide(store).map(s => s.id)).toEqual(["a", "b"])
  expect(windowClip(store)).toBeUndefined()
})

test("ページのタイプが slide に置けない形が混じれば、何も置かずにトーストで知らせる", () => {
  const store = ready()
  store.actions.select("s1", ["a"])
  command(store, "slide-copy")
  const clip = windowClip(store) as SlideClip
  const box = { ...clip.shapes[0]!, id: "x", item: "@matomezu/box:shape-box", props: {} }
  setWindowClip(store, "@matomezu/slide:clip", { shapes: [...clip.shapes, box] })
  command(store, "slide-paste-at")
  expect(slide(store)).toHaveLength(2)
  expect(store.state.getState().toasts).toHaveLength(1)
})

test(" matomezuクリップ置き場の物が図面の写しなら、スライドの貼り付けは押せない", () => {
  const store = ready()
  store.actions.select("s1", ["a"])
  command(store, "slide-copy")
  setWindowClip(store, "@matomezu/paper:clip", { shapes: [], connectors: [] })
  expect(command(store, "slide-paste-at")).toBe(false)
  expect(slide(store)).toHaveLength(2)
})

test("複製は選んだ物を 16px 右下に貼り、 matomezuクリップ置き場は変えない", () => {
  const store = ready()
  expect(command(store, "slide-duplicate")).toBe(false)
  store.actions.select("s1", ["b"])
  command(store, "slide-duplicate")
  expect(slide(store).slice(2).map(at)).toEqual([{ x: 216, y: 116 }])
  expect(store.state.getState().windowClip).toBe(NO_WINDOW_CLIP)
})

test("OS のクリップボードから読んだ写しは、アイテムの定義の項目と形で確かめる", () => {
  const ok = { shapes: [shape("a", ELLIPSE, 0, 0)] }
  expect(slideClipOfData(CORE_CATALOG, ok)).toEqual(ok as never)
  expect(slideClipOfData(CORE_CATALOG, { shapes: [] })).toBeNull()
  expect(slideClipOfData(CORE_CATALOG, { shapes: [{ ...shape("a", TEXT, 0, 0), props: { text: 1 } }] })).toBeNull()
  expect(slideClipOfData(CORE_CATALOG, { shapes: [{ item: "nothing", x: 0, y: 0 }] })).toBeNull()
  expect(slideClipOfData(CORE_CATALOG, "x")).toBeNull()
})

test("ポインタの所に貼る位置は、写した物全体の左上を合わせ、形どうしの並びは保つ", () => {
  const clip = { shapes: [shape("a", ELLIPSE, 10, 20), shape("b", TEXT, 200, 100)] } as unknown as SlideClip
  expect(clipAt(clip, { x: 50.4, y: 60 }).shapes.map(at)).toEqual([
    { x: 50, y: 60 },
    { x: 240, y: 140 },
  ])
})

test("キーのコピーは、写した物の文字を OS のクリップボードの text/plain にも書く（文字の無い物は飛ばす）", () => {
  const store = newStore({ books: [slideBook()], clipboardEventOf: key => CLIPBOARD_KEYS[key] })
  store.actions.select("s1", ["a", "b"])
  expect(store.actions.pressKey("Mod+C", ["@matomezu/slide:slide"])).toBe("waits")
  const data = new Map<string, string>()
  const carried = {
    getData: (f: string) => data.get(f) ?? "",
    setData: (f: string, v: string) => void data.set(f, v),
    files: [],
  }
  expect(store.clipboardEvent("copy", carried, "http://localhost:1")).toBe(true)
  expect(data.get("text/plain")).toBe("字")
})

test("文字枠の名前は、書いた文字（文字の装飾を読む）", () => {
  const def = CORE_CATALOG.items.get(TEXT)
  const written = "**注意** {warn:x}\n2*3"
  const name = def?.kind === "shape" ? (def.labelOf?.({ ...shape("t", TEXT, 0, 0, { text: written }) }, "t") ?? "") : ""
  expect(plainText(name, "rich")).toBe("注意 x\n2*3")
})

test("複製は、拡大率を持つ形を同じ拡大率と大きさで貼る（貼る先のタイプも拡大して描く形なので、拡大率を写す）", () => {
  const rounded = {
    id: "r",
    item: "@matomezu/shape:shape-rounded",
    x: 10,
    y: 20,
    w: 345.6,
    h: 144,
    scale: 3.6,
    props: { caption: "", captionAlign: "center" },
  }
  const book = testBook("b1", "スライド", [
    testBinder(
      "b1-slides",
      "スライド",
      SLIDE,
      withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [rounded as never]),
    ),
  ])
  const store = newStore({ books: [book] })
  store.actions.select("s1", ["r"])
  expect(command(store, "slide-duplicate")).toBe(true)
  const copied = (slide(store) as unknown as (typeof rounded)[]).find(s => s.id !== "r")
  expect(copied).toMatchObject({ w: 345.6, h: 144, scale: 3.6 })
})

test("字の無い番号の丸は、貼っても複製しても空のまま（置くときと違い、次の番号を入れない）", () => {
  const circle = (id: string, caption: string, x: number) => ({
    id,
    item: "@matomezu/shape:shape-number-circle",
    x,
    y: 20,
    w: 76.8,
    h: 76.8,
    scale: 2.4,
    props: { caption, captionAlign: "center" },
  })
  for (const id of ["slide-paste-at", "slide-duplicate"]) {
    const book = testBook("b1", "スライド", [
      testBinder(
        "b1-slides",
        "スライド",
        SLIDE,
        withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
          circle("n3", "3", 10) as never,
          circle("e", "", 200) as never,
        ]),
      ),
    ])
    const store = newStore({ books: [book] })
    store.actions.select("s1", ["e"])
    command(store, "slide-copy")
    expect(command(store, id)).toBe(true)
    expect(
      slide(store)
        .slice(2)
        .map(s => s.props),
    ).toEqual([{ caption: "", captionAlign: "center" }])
  }
})

test("写しの中に合わない形が 1 つでもあれば、前の形も置かずにトーストで知らせる", () => {
  const store = ready()
  store.actions.select("s1", ["a"])
  command(store, "slide-copy")
  const clip = windowClip(store) as SlideClip
  const bad = { ...shape("x", TEXT, 0, 0), props: { text: 1 } }
  setWindowClip(store, "@matomezu/slide:clip", { shapes: [...clip.shapes, bad] })
  command(store, "slide-paste-at")
  expect(slide(store)).toHaveLength(2)
  expect(store.state.getState().toasts).toHaveLength(1)
})
