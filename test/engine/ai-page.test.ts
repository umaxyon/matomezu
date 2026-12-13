// 常駐のエンジンが AI に見せるページ: ページ 1 枚の入口（read_page）は、ブックの中のページでも、ブックをまとめて読む入口（read_book）と同じ物を答える
import { expect, test } from "bun:test"
import "../../web/src/engine/engine"
import { pagesOf } from "../../web/src/core/book"
import { backgroundIdsForAi, itemForAi, pageForAi, pageLookForAi, pageOutlineForAi } from "../../web/src/engine/ai-page"
import { searchableOf } from "../../web/src/plugins/base/search/search"
import { blocksOf, NEST_BOX } from "../boxes"
import {
  DIR,
  DRAWING,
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
  matomezuAiPageLook(page: string, settings: string, within: string): string
  matomezuAiPage(page: string, book: string, backyards: string): string
}
const FLOW_BOX = "@matomezu/box:shape-box"
const box = (id: string, x: number, shapes: object[] = []) => ({
  id,
  x,
  y: 20,
  item: NEST_BOX,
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

// ページ page の検索単位の名前（truncated の parts と同じ名前で答える）
function pieceNames(page: object): string[] {
  const searchable = searchableOf(CORE_CATALOG, page as never)
  return searchable === "none" ? [] : searchable.piecesOf(page as never, CORE_CATALOG).map(p => p.piece)
}

// 形の大きさを変えるアクション
const RESIZE = "@matomezu/paper:item-resize"

test("ページ 1 枚の placed は、どのタイプのページでも（バインダの中も）、ブックをまとめて読んだ placed のそのページの分と同じ", () => {
  const all = JSON.parse(engine.matomezuAiPlaced(JSON.stringify(book))) as Record<string, unknown>
  const pages = pagesOf(book)
  expect(pages.map(p => p.id)).toEqual(["p1", "p2", "p3", "p4", "p5", "p6", "s1", "s2"])
  // 答えないページ（紙とスライドでないタイプ）は載せない
  expect(Object.keys(all)).toEqual(["p1", "p2", "p3", "s1", "s2"])
  for (const page of pages)
    expect(JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", "")).placed).toEqual(all[page.id])
  expect(all.p1).toHaveLength(3)
})

test("読めないページは placed・truncated・colors を添えない。AI に見せるページは渡したまま", () => {
  const broken = JSON.stringify({ ...drawingPage("x"), items: 1 })
  const none = {}
  expect(JSON.parse(engine.matomezuAiPageLook(broken, "", ""))).toEqual(none)
  expect(JSON.parse(engine.matomezuAiPageLook(JSON.stringify({ id: "x", type: "nope" }), "", ""))).toEqual(none)
  expect(engine.matomezuAiPage(broken, "", "[]")).toBe(broken)
})

test("背景を持つタイプのページは、背景の形を見せず、形の数と文字だけを background に入れる（スライドのページはそのまま）", () => {
  const drawing = JSON.parse(engine.matomezuAiPage(JSON.stringify(pagesOf(book)[1]), "", "[]"))
  expect(drawing.slide).toBeUndefined()
  expect(drawing.background).toEqual({ shapes: 1, texts: ["社外秘"] })
  const slide = JSON.stringify(withSlide(testPage(SLIDE, "s1"), [text("t2")]))
  expect(engine.matomezuAiPage(slide, "", "[]")).toBe(slide)
})

test("ページの背景（part が background）は、背景の形だけのページを図形の情報も含めて答え、描いた位置は slide の座標のまま。目次・物 1 つ・形の id も背景の形から。背景を持たないタイプのページは null", () => {
  const of = { catalog: { core: CORE_CATALOG } } as never
  const at = { book: "", backyards: "[]" }
  const ellipse = { id: "e1", item: "@matomezu/slide:slide-ellipse", x: 5, y: 6, w: 100, h: 60, props: {} }
  const page = JSON.stringify(withSlide(testPage(DRAWING, "p1", { items: [] }), [text("t2"), ellipse]))
  const background = JSON.parse(pageForAi(of, page, at, "background"))
  expect(background.items).toBeUndefined()
  expect(background.slide.map((s: { id: string }) => s.id)).toEqual(["t2", "e1"])
  const look = JSON.parse(pageLookForAi(of, page, "", "", "background"))
  expect(look.placed[1]).toEqual({ id: "e1", x: 5, y: 6, w: 100, h: 60 })
  expect(look.overlaps).toBeUndefined()
  const outlined = JSON.parse(pageOutlineForAi(of, page, at, "background"))
  expect(outlined.slide[1]).toEqual({ id: "e1", item: "@matomezu/slide:slide-ellipse", size: expect.any(Number) })
  expect(JSON.parse(itemForAi(of, page, "e1", at, "background"))).toEqual({ item: ellipse, ids: ["e1"] })
  // read_page の物 1 つは、背景の形を引かない
  expect(JSON.parse(itemForAi(of, page, "e1", at, "page"))).toBeNull()
  const markdown = JSON.stringify(testPage(MARKDOWN, "m1", { title: "m" }))
  expect(JSON.parse(pageForAi(of, markdown, at, "background"))).toBeNull()
  expect(JSON.parse(backgroundIdsForAi(of, page))).toEqual(["t2", "e1"])
  expect(JSON.parse(backgroundIdsForAi(of, markdown))).toBeNull()
})

test("本体を slide に持つページ（スライド）の目次は slide も目次にし、item は slide の形も引く", () => {
  const of = { catalog: { core: CORE_CATALOG } } as never
  const slide = JSON.stringify(withSlide(testPage(SLIDE, "s1"), [text("t2")]))
  const at = { book: "", backyards: "[]" }
  const outlined = JSON.parse(pageOutlineForAi(of, slide, at, "page"))
  expect(outlined.slide).toEqual([{ id: "t2", item: "@matomezu/slide:slide-text", size: expect.any(Number) }])
  expect(JSON.parse(itemForAi(of, slide, "t2", at, "page"))).toMatchObject({ item: { id: "t2" }, ids: ["t2"] })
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
  const outlined = JSON.parse(pageOutlineForAi(of, page, at, "page"))
  expect(outlined.items).toEqual([{ id: "i1", item: "@matomezu/drawing:box", size: expect.any(Number) }])
  expect(outlined.drawn).toEqual(["目次"])
  expect(JSON.parse(itemForAi(of, page, "d1", at, "page"))).toEqual({ item: "1 つ", ids: ["d1"] })
  // バックヤードに無いブックのページには置かない
  expect(JSON.parse(pageOutlineForAi(of, page, { book: "b2", backyards: "[]" }, "page")).drawn).toBeUndefined()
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
  const outlined = JSON.parse(pageOutlineForAi(of, json, at, "page"))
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
  expect(JSON.parse(itemForAi(of, json, "t3", at, "page"))).toEqual({ item: page.terms[2], ids: ["t3"] })
  expect(JSON.parse(itemForAi(of, json, "none", at, "page"))).toBeNull()
  expect(JSON.parse(pageForAi(of, json, at, "page"))).toEqual(page)
  // フィールドの無いページには、目次も置かない
  const { terms: _, ...empty } = page
  expect(JSON.parse(pageOutlineForAi(of, JSON.stringify(empty), at, "page"))).toEqual(empty)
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
  expect(full.pages[0].background).toEqual({ shapes: 1, texts: ["社外秘"] })
  expect(full.answers).toEqual({})
  expect(fulls.matomezuAiFulls("@matomezu/base:mail", JSON.stringify([receipt]))).toBe("null")
})

test("紙のページは、文字が全部は出ない物（キャプションは項目の名前、箱はブロックの id。要る大きさも）と、描いた色（既定と違う形だけ）も答える", () => {
  const long = "とても長い文字がここに続いていて、この狭い形の中には決して収まりきらない"
  const flowBox = (id: string, x: number) => ({ ...box(id, x), item: FLOW_BOX })
  const page = testPage(FLOWCHART, "q", {
    title: "q",
    items: [
      { ...flowBox("a", 10), blocks: blocksOf("a", long, long, long) },
      { ...flowBox("b", 200), props: { color: "#ff0000" } },
      { id: "s", item: "@matomezu/shape:shape-rounded", x: 400, y: 20, w: 80, h: 40, props: { caption: long } },
      { id: "u", item: "@matomezu/shape:shape-rounded", x: 400, y: 120, w: 200, h: 40, props: { caption: "短い" } },
    ],
  } as never)
  const look = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", ""))
  expect(look.truncated).toEqual([
    { id: "a", parts: ["a-b0", "a-b1", "a-b2"], fixes: [{ action: RESIZE, args: { item: "a", h: 672 } }] },
    { id: "s", parts: ["caption"], fixes: [{ action: RESIZE, args: { item: "s", w: 510 } }] },
  ])
  expect(Object.keys(look.colors.defaults)).toEqual([FLOW_BOX, "@matomezu/shape:shape-rounded"])
  expect(look.colors.overrides).toEqual({ b: { fill: "#ff0000", text: "#ffffff", line: expect.anything() } })
  expect(look.colors.paper).not.toBe("unknown")
  // 物を指したとき（within）は、その物の分だけ: 既定と違う色も、既定もその物のアイテムだけ
  const one = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", JSON.stringify(["s"])))
  expect(one.placed.map((p: { id: string }) => p.id)).toEqual(["s"])
  expect(one.truncated).toEqual([
    { id: "s", parts: ["caption"], fixes: [{ action: RESIZE, args: { item: "s", w: 510 } }] },
  ])
  expect(Object.keys(one.colors.defaults)).toEqual(["@matomezu/shape:shape-rounded"])
  expect(one.colors.overrides).toEqual({})
  const red = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", JSON.stringify(["b"])))
  expect(Object.keys(red.colors.overrides)).toEqual(["b"])
  expect(red.truncated).toEqual([])
})

test("紙のページは語の途中で折り返した所（brokenWords）も答える（形のキャプション・線のキャプション。物を指したときはその物の分だけ）", () => {
  const PERSON = "@matomezu/art:shape-person"
  const art = (id: string, x: number, w: number, caption: string) => ({
    id,
    item: PERSON,
    x,
    y: 20,
    w,
    props: { caption },
  })
  const page = drawingPage("q", {
    title: "q",
    items: [
      art("a", 10, 149, "人（画面：React・ブラウザ）"),
      art("b", 300, 135, "ブックを SQLite に保存"),
      art("c", 600, 160, "短い"),
      art("d", 0, 64, "x"),
      art("e", 80, 64, "y"),
      {
        id: "l",
        item: "@matomezu/line:connector-line",
        from: "d",
        to: "e",
        props: { route: "straight", caption: "コンピューター" },
      },
    ],
  } as never)
  const look = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", ""))
  expect(look.brokenWords).toEqual([
    { id: "a", part: "caption", before: "ブラ", after: "ウザ" },
    { id: "b", part: "caption", before: "保", after: "存" },
    { id: "l", part: "caption", before: "コン", after: "ピュー" },
    { id: "l", part: "caption", before: "ピュー", after: "ター" },
  ])
  const one = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", JSON.stringify(["b"])))
  expect(one.brokenWords).toEqual([{ id: "b", part: "caption", before: "保", after: "存" }])
})

test("スライドのページは、拡大率を持つ形の語の途中の折り返しを、中身を描く大きさで答える", () => {
  const art = {
    id: "a",
    item: "@matomezu/art:shape-person",
    x: 0,
    y: 0,
    w: 298,
    scale: 2,
    props: { caption: "人（画面：React・ブラウザ）" },
  }
  const page = withSlide(testPage(SLIDE, "s", { title: "s" }), [art])
  const look = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", ""))
  expect(look.brokenWords).toEqual([{ id: "a", part: "caption", before: "ブラ", after: "ウザ" }])
})

test("木のページは、語の途中で折り返した節のキャプション（節の大きさの選び方で）と根の本文を、節の id ごとの名前で答える", () => {
  const long = "コンピューターネットワークのプロトコル"
  const page = testPage(TREE, "t", {
    title: "t",
    root: {
      id: "r",
      caption: "根",
      body: long + long,
      showBody: true,
      children: [
        { id: "k", caption: long, size: "wrap-10", children: [] },
        { id: "f", caption: long, children: [] },
      ],
    },
  } as never)
  const look = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", ""))
  const parts = look.brokenWords.map((b: { id: string; part: string }) => `${b.id} ${b.part}`)
  expect(parts).toContain("r r/body")
  expect(parts).toContain("k k/caption")
  // 最大で固定の節は 1 行で … に切るので、折り目は無い（切れた分は truncated）
  expect(parts.filter((p: string) => p.startsWith("f "))).toEqual([])
})

test("紙のページは重なった物（overlaps）も答え、物を指したとき（within）は、その物か、その物にかぶる物の組だけを残す。重なりの無いページは空の並び", () => {
  const SHAPE = "@matomezu/shape:shape-rounded"
  const shape = (id: string, x: number) => ({ id, item: SHAPE, x, y: 100, w: 80, h: 40, props: {} })
  const page = testPage(FLOWCHART, "q", {
    title: "q",
    items: [
      shape("a", 0),
      shape("m", 200),
      shape("b", 400),
      { id: "l", item: "@matomezu/line:connector-line", from: "a", to: "b", props: { route: "straight" } },
    ],
  } as never)
  const crossing = { kind: "crosses-shape", id: "l", over: "m", at: { x: 200, y: 120, w: 80, h: 0 } }
  const look = (within: string[] | undefined) =>
    JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", within ? JSON.stringify(within) : "")).overlaps
  expect(look(undefined)).toEqual([crossing])
  expect(look(["m"])).toEqual([crossing])
  expect(look(["l"])).toEqual([crossing])
  expect(look(["a"])).toEqual([])
  const apart = testPage(FLOWCHART, "r", { title: "r", items: [shape("a", 0)] } as never)
  expect(JSON.parse(engine.matomezuAiPageLook(JSON.stringify(apart), "", "")).overlaps).toEqual([])
})

test("木のページは、キャプションが … で切れた節（最大で固定）と、節と線の描いた色（色を持つ節だけ形ごとに）を答える", () => {
  const long = "とても長いキャプションで十字を超えてしまう"
  const page = testPage(TREE, "t", {
    title: "t",
    root: {
      id: "r",
      caption: "根",
      children: [
        { id: "k", caption: long, size: "fixed-10", children: [] },
        { id: "g", caption: long, size: "grow", color: "#ff0000", children: [] },
      ],
    },
  })
  const look = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", ""))
  // 直すのは、切れない一番狭い選び方（最大で固定の 30 字）にする node-update
  expect(look.truncated).toEqual([
    {
      id: "k",
      parts: ["k/caption"],
      fixes: [{ action: "@matomezu/tree:node-update", args: { node: "k", size: "fixed-30" } }],
    },
  ])
  expect(pieceNames(page)).toContain("k/caption")
  const fix = look.truncated[0].fixes[0]
  expect(CORE_CATALOG.actions.get(fix.action)?.args.safeParse(fix.args).success).toBe(true)
  expect(Object.keys(look.colors.defaults)).toEqual(["node", "line"])
  expect(Object.keys(look.colors.overrides)).toEqual(["g"])
  expect(look.colors.overrides.g.fill).toBe("#ff0000")
})

test("ディレクトリのページは、紙の右で … で切れた説明と、行と罫線の描いた色を答える", () => {
  const page = testPage(DIR, "d", {
    title: "d",
    root: {
      id: "d",
      kind: "folder",
      name: "proj",
      children: [
        { id: "f", kind: "file", name: "a.ts", description: "とても長い説明".repeat(40) },
        { id: "g", kind: "file", name: "b.ts", description: "短い" },
      ],
    },
  })
  const look = JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", ""))
  expect(look.truncated).toEqual([{ id: "f", parts: ["f/description"] }])
  expect(pieceNames(page)).toContain("f/description")
  expect(Object.keys(look.colors.defaults)).toEqual(["row", "line"])
  expect(look.colors.overrides).toEqual({})
})

test("ページで使った文字の色は、利用者の設定の上書き（read_settings と同じ設定の形）を重ねて答える", () => {
  const page = drawingPage("w", {
    title: "w",
    items: [{ ...box("a", 10), blocks: blocksOf("a", "{warn:注意}") }],
  } as never)
  const settings = JSON.stringify({ "@matomezu/base:text-colors": { "@matomezu/base:warn": "#123456" } })
  expect(JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), settings, "")).colors.textColors).toEqual({
    warn: "#123456",
  })
  expect(JSON.parse(engine.matomezuAiPageLook(JSON.stringify(page), "", "")).colors.textColors.warn).not.toBe("#123456")
})
