// 常駐のエンジンが AI に見せるページ: ページ 1 枚の入口（read_page）は、ブックの中のページでも、ブックをまとめて読む入口（read_book）と同じ物を答える
import { expect, test } from "bun:test"
import "../../web/src/engine/engine"
import { pagesOf } from "../../web/src/core/book"
import { itemForAi, pageForAi, pageOutlineForAi } from "../../web/src/engine/ai-page"
import { blocksOf } from "../boxes"
import {
  DIR,
  drawingPage,
  FLOWCHART,
  MARKDOWN,
  SLIDE,
  TREE,
  testBinder,
  testBook,
  testPage,
  withSlide,
} from "../lineup"
import { CORE_CATALOG } from "../support"

const engine = globalThis as unknown as {
  matomezuAiPlaced(book: string): string
  matomezuAiPagePlaced(page: string): string
  matomezuAiPage(page: string, book: string, backyards: string): string
}
const BOX = "@matomezu/box:shape-nest-box"
const box = (id: string, x: number, shapes: object[] = []) => ({
  id,
  x,
  y: 20,
  item: BOX,
  w: 64,
  h: 64,
  props: {},
  blocks: blocksOf(id, id),
  ...(shapes.length > 0 ? { shapes } : {}),
})
const text = (id: string) => ({
  id,
  item: "@matomezu/slide:slide-text",
  x: 1,
  y: 2,
  w: 300,
  h: 40,
  props: { text: "社外秘" },
})

const book = testBook("b1", "ブック", [
  drawingPage("p1", { title: "p1", items: [box("a", 10, [box("c", 8)]), box("b", 400)] } as never),
  withSlide(drawingPage("p2", { title: "p2" }), [text("t1")]),
  testPage(FLOWCHART, "p3", { title: "p3" }),
  testPage(TREE, "p4", {
    title: "p4",
    root: { id: "r", caption: "根", children: [{ id: "k", caption: "子", children: [] }] },
  }),
  testPage(DIR, "p5", {
    title: "p5",
    root: { id: "d", kind: "folder", name: "proj", children: [{ id: "f", kind: "file", name: "a.ts" }] },
  } as never),
  testPage(MARKDOWN, "p6", { title: "p6" }),
  testBinder("n1", "スライド", SLIDE, testPage(SLIDE, "s1", { title: "s1" }), testPage(SLIDE, "s2", { title: "s2" })),
])

test("ページ 1 枚の placed は、どのタイプのページでも（バインダの中も）、ブックをまとめて読んだ placed のそのページの分と同じ", () => {
  const all = JSON.parse(engine.matomezuAiPlaced(JSON.stringify(book))) as Record<string, unknown>
  const pages = pagesOf(book)
  expect(pages.map(p => p.id)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6", "s1", "s2"])
  expect(Object.keys(all)).toEqual(pages.map(p => p.id))
  for (const page of pages) expect(JSON.parse(engine.matomezuAiPagePlaced(JSON.stringify(page)))).toEqual(all[page.id])
  expect(all.p1).toHaveLength(3)
})

test("読めないページの placed は null、AI に見せるページは渡したまま", () => {
  const broken = JSON.stringify({ ...drawingPage("x"), items: 1 })
  expect(engine.matomezuAiPagePlaced(broken)).toBe("null")
  expect(engine.matomezuAiPagePlaced(JSON.stringify({ id: "x", type: "nope" }))).toBe("null")
  expect(engine.matomezuAiPage(broken, "", "[]")).toBe(broken)
})

test("背景を持つタイプのページは、背景の形を見せず、その文字だけを background に入れる（スライドのページはそのまま）", () => {
  const drawing = JSON.parse(engine.matomezuAiPage(JSON.stringify(pagesOf(book)[1]), "", "[]"))
  expect(drawing.slide).toBeUndefined()
  expect(drawing.background).toEqual({ texts: ["社外秘"] })
  const slide = JSON.stringify(withSlide(testPage(SLIDE, "s1"), [text("t2")]))
  expect(engine.matomezuAiPage(slide, "", "[]")).toBe(slide)
})

test("items とビューが描く物（aiDrawn）を両方持つタイプの目次は、items も drawn も目次にする。item は描く物の id でも引ける", () => {
  const drawing = CORE_CATALOG.pageTypes.get("@matomezu/drawing:drawing")
  if (!drawing) throw new Error("no drawing type")
  const aiDrawn = {
    aiDescription: "d",
    readsOf: () => [],
    drawnOf: () => ({ all: ["全部"], outline: ["目次"], items: new Map([["d1", "1 つ"]]) }),
  }
  const core = {
    ...CORE_CATALOG,
    pageTypes: new Map([...CORE_CATALOG.pageTypes, [drawing.id, { ...drawing, aiDrawn }]]),
  }
  const of = { catalog: { core } } as never
  const yard = {
    folderRole: "backyard",
    id: "y",
    backyard: "x:y",
    lineup: [{ kind: "book", id: "b1", workKey: { subject: "s", id: "1" } }],
  }
  const at = { book: "b1", backyards: JSON.stringify([yard]) }
  const page = JSON.stringify({
    id: "p1",
    type: drawing.id,
    items: [{ id: "i1", item: "@matomezu/drawing:box", x: 0, y: 0 }],
  })
  const outlined = JSON.parse(pageOutlineForAi(of, page, at))
  expect(outlined.items).toEqual([{ id: "i1", item: "@matomezu/drawing:box", size: expect.any(Number) }])
  expect(outlined.drawn).toEqual(["目次"])
  expect(JSON.parse(itemForAi(of, page, "d1", at))).toEqual({ item: "1 つ", ids: ["d1"] })
  // バックヤードに無いブックのページには置かない
  expect(JSON.parse(pageOutlineForAi(of, page, { book: "b2", backyards: "[]" })).drawn).toBeUndefined()
})

test("フィールドの目次（aiFieldsOutline）を名乗ったタイプは、目次ではそのフィールドの代わりに目次を、item では id で引いた 1 つを答える。全文とほかのフィールドは変わらない", () => {
  const of = { catalog: { core: CORE_CATALOG } } as never
  const row = (id: string, term: string, category: string) => ({ id, term, meaning: `${term}の意味`, category })
  const page = {
    id: "g1",
    type: "@matomezu/project-glossary:project-glossary",
    title: "用語集",
    terms: [row("t1", "ブック", "本"), row("t2", "余り", ""), row("t3", "ページ", "本")],
    banned: [{ id: "b1", word: "頁", instead: "ページ" }],
  }
  const json = JSON.stringify(page)
  // ブックの外のページとしても引ける（バックヤードもレコードも要らない）
  const at = { book: "", backyards: "[]" }
  const outlined = JSON.parse(pageOutlineForAi(of, json, at))
  expect(outlined).toMatchObject({ id: "g1", title: "用語集", banned: page.banned })
  expect(outlined.terms).toEqual([
    {
      category: "本",
      terms: [
        { id: "t1", term: "ブック" },
        { id: "t3", term: "ページ" },
      ],
    },
    { category: "", terms: [{ id: "t2", term: "余り" }] },
  ])
  expect(JSON.parse(itemForAi(of, json, "t3", at))).toEqual({ item: page.terms[2], ids: ["t3"] })
  expect(JSON.parse(itemForAi(of, json, "none", at))).toBeNull()
  expect(JSON.parse(pageForAi(of, json, at))).toEqual(page)
  // フィールドの無いページには、目次も置かない
  const { terms: _, ...empty } = page
  expect(JSON.parse(pageOutlineForAi(of, JSON.stringify(empty), at))).toEqual(empty)
})

test("アンサー控えの全文（aiFull）は、写したページを read_page と同じ形にする（背景は名前だけ）。aiFull を書かない種類は null", () => {
  const fulls = globalThis as unknown as { matomezuAiFulls(kind: string, records: string): string }
  const receipt = {
    id: "s1",
    book: "b1",
    title: "配置の相談",
    workroom: "r1",
    answers: {},
    sent: [],
    pages: [withSlide(drawingPage("p2", { title: "p2" }), [text("t1")])],
    openedAt: "2026-12-05T00:00:00.000Z",
    submittedAt: "2026-12-05T00:01:00.000Z",
  }
  const [full] = JSON.parse(fulls.matomezuAiFulls("@matomezu/base:answer-receipt", JSON.stringify([receipt])))
  expect(full.pages[0].slide).toBeUndefined()
  expect(full.pages[0].background).toEqual({ texts: ["社外秘"] })
  expect(full.answers).toEqual({})
  expect(fulls.matomezuAiFulls("@matomezu/base:mail", JSON.stringify([receipt]))).toBe("null")
})
