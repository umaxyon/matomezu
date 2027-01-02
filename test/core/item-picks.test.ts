// タイプがアイテムをケイパビリティの印でも選ぶ（items.allowed・slide.allowed・slide.scaled の { capability }）: 台帳アセンブルが、印の場所に、
// そのケイパビリティを持つ形を機能台帳の順で広げる（並べた物は二度入れない）。形でない物を選べば E069

import { expect, test } from "bun:test"
import type { PageTypeId } from "../../web/src/core/catalog"
import { buildCoreCatalog, type CoreCatalogInput } from "../../web/src/core/core-catalog"
import type { ItemDef, ShapeItemDef } from "../../web/src/core/def/item"
import type { ItemPick, PageTypeDef } from "../../web/src/core/def/page-type"
import { slideShapeSchema } from "../../web/src/core/placed"
import type { PageOf } from "../../web/src/core/schema/book"
import { ON_SLIDE_CHECK } from "../../web/src/plugins/base/place/on-slide-check"
import { ARTS } from "../../web/src/plugins/items/art/art"
import { DIR as DIR_TYPE } from "../../web/src/plugins/page-types/dir/dir"
import { DRAWING as DRAWING_TYPE } from "../../web/src/plugins/page-types/drawing/drawing"
import { FLOWCHART as FLOWCHART_TYPE } from "../../web/src/plugins/page-types/flowchart/flowchart"
import { SLIDE_PAGE } from "../../web/src/plugins/page-types/slide-page/slide-page"
import { TREE as TREE_TYPE } from "../../web/src/plugins/page-types/tree/tree"
import { DIR, DRAWING, FLOWCHART, SLIDE, TREE } from "../lineup"
import { BUILTIN_PARTS, CORE_CATALOG, pageTypeOf } from "../support"

const ART = "@matomezu/base:art"
const ART_IDS = ARTS.map(a => a.item.id)
const BIRD = "@matomezu/bird:shape-bird"
const SERVICE_ICON = "@matomezu/service-icon:shape-service-icon"
const CAT = "@matomezu/art:shape-cat"

// ビルトインの組の図面のタイプを、items（と slide）を書き換えた物にして組む
function withDrawing(change: Partial<Pick<PageTypeDef<ItemPick>, "items" | "slide">>, items = BUILTIN_PARTS.items) {
  const drawing = pageTypeOf(DRAWING)
  const parts: CoreCatalogInput = {
    ...BUILTIN_PARTS,
    items,
    pageTypes: BUILTIN_PARTS.pageTypes.map(t => (t === drawing ? { ...drawing, ...change } : t)),
  }
  return parts
}

const problemsOf = (parts: CoreCatalogInput): string[] => {
  try {
    buildCoreCatalog(parts)
    return []
  } catch (e) {
    return ((e as { details?: { code: string }[] }).details ?? []).map(p => p.code)
  }
}

test("図面は印でシェイプを選び、組み上がった並びは、印の場所に art の絵を並べた順", () => {
  expect(DRAWING_TYPE.items.allowed).toContainEqual({ capability: ART })
  expect(CORE_CATALOG.pageTypes.get(DRAWING)?.items.allowed).toEqual([
    "@matomezu/box:shape-nest-box",
    "@matomezu/list:shape-list",
    "@matomezu/data:shape-data",
    "@matomezu/box:shape-notice",
    "@matomezu/box:shape-heading",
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
    ...ART_IDS,
    BIRD,
    SERVICE_ICON,
    "@matomezu/rating:shape-rating",
    "@matomezu/scrap:shape-scrap-box",
    "@matomezu/line:connector-line",
  ])
})

test("フローチャートは id で並べた art の絵だけを置ける", () => {
  const allowed = CORE_CATALOG.pageTypes.get(FLOWCHART)?.items.allowed ?? []
  expect(allowed.filter(id => id.startsWith("@matomezu/art:"))).toEqual(ART_IDS)
})

test("印は、その場所に機能台帳の順で広げ、並べた物は二度入れない。あとから足したシェイプは後ろに並ぶ", () => {
  const cat = BUILTIN_PARTS.items.find(i => i.id === CAT) as ItemDef
  const added = { ...cat, id: "@ex/pictures:shape-whale" } // 追加プラグインのシェイプ（機能台帳の後ろ）
  const catalog = buildCoreCatalog(
    withDrawing({ items: { allowed: [CAT, { capability: ART }, "@matomezu/line:connector-line"] } }, [
      ...BUILTIN_PARTS.items,
      added,
    ]),
  )
  expect(catalog.pageTypes.get(DRAWING)?.items.allowed).toEqual([
    CAT,
    ...ART_IDS.filter(id => id !== CAT),
    BIRD,
    SERVICE_ICON,
    "@ex/pictures:shape-whale",
    "@matomezu/line:connector-line",
  ])
})

test("slide.allowed にも印を書け、広げた並びにケイパビリティ on-slide の確かめがかかる", () => {
  const onSlide = BUILTIN_PARTS.items.filter(i => i.capabilities.includes("@matomezu/base:on-slide")).map(i => i.id)
  const catalog = buildCoreCatalog(
    withDrawing({ slide: { allowed: [{ capability: "@matomezu/base:on-slide" }], background: true } }),
  )
  expect(catalog.pageTypes.get(DRAWING)?.slide?.allowed).toEqual(onSlide)
  // on-slide でない形（回せる印だけを持つ形）を印で選べば、広げた並びの確かめ（base の台帳アセンブルのときの確かめ）で断る
  const cat = BUILTIN_PARTS.items.find(i => i.id === CAT) as ItemDef
  const offSlide = { ...cat, id: "@ex/pic:off", capabilities: ["connectable", "@matomezu/slide:rotates"] } as ItemDef
  const marked = buildCoreCatalog(
    withDrawing({ slide: { allowed: [{ capability: "@matomezu/slide:rotates" }], background: true } }, [
      ...BUILTIN_PARTS.items,
      offSlide,
    ]),
  )
  expect(ON_SLIDE_CHECK(marked).map(p => p.code)).toContain("E134")
})

// slide に置く形: 中身ごと拡大して描く形（テキストレンジ・リスト・art の絵）と、描画シェイプ・スクラップボックス
const BASIC_SHAPES = [
  "rounded",
  "diamond",
  "parallelogram",
  "parallelogram-reversed",
  "trapezoid",
  "trapezoid-reversed",
  "hexagon",
  "circle",
].map(n => `@matomezu/shape:shape-${n}`)
const SLIDE_SHAPES = ["text", "rectangle", "ellipse", "line", "block-arrow", "callout", "pattern", "curve"].map(
  n => `@matomezu/slide:slide-${n}`,
)

// 中に文字を書く形のうち、slide に置く物（星形は中身ごとは拡大しない）
const STAR = "@matomezu/shape:shape-star"
const NUMBER_CIRCLE = "@matomezu/shape:shape-number-circle"
// リストは、高さを中身に合わせ、幅だけを変えて中身ごと拡大する
const LIST = "@matomezu/list:shape-list"

test("スライドと背景の slide.allowed と slide.scaled は、どのタイプも印で選び、機能台帳の順に、テキストレンジ・番号の丸・art の絵・リストを中身ごと拡大する（星形は allowed だけ）", () => {
  const types = [
    [SLIDE, SLIDE_PAGE],
    [DRAWING, DRAWING_TYPE],
    [FLOWCHART, FLOWCHART_TYPE],
    [TREE, TREE_TYPE],
    [DIR, DIR_TYPE],
  ] as const
  for (const [type, def] of types) {
    const written: readonly ItemPick[] = [...def.slide.allowed, ...def.slide.scaled.items]
    expect(written.every(p => typeof p !== "string")).toBe(true)
    const slide = CORE_CATALOG.pageTypes.get(type)?.slide
    expect(slide?.allowed).toEqual([
      ...SLIDE_SHAPES,
      ...BASIC_SHAPES,
      STAR,
      NUMBER_CIRCLE,
      ...ART_IDS,
      BIRD,
      SERVICE_ICON,
      "@matomezu/bundled-image:shape-bundled-image",
      "@matomezu/scrap:shape-scrap-box",
      LIST,
    ])
    expect(slide?.scaled?.items).toEqual([...BASIC_SHAPES, NUMBER_CIRCLE, ...ART_IDS, BIRD, SERVICE_ICON, LIST])
  }
})

test("slide.scaled の印は slide.allowed の中から選び、allowed の順にそろえる。外から足した絵は、印で選ぶ背景で拡大率を持つ", () => {
  const cat = BUILTIN_PARTS.items.find(i => i.id === CAT) as ItemDef
  const whale = { ...cat, id: "@ex/pictures:shape-whale" } as ItemDef // 追加プラグインのシェイプ（機能台帳の後ろ）
  const items = [...BUILTIN_PARTS.items, whale]
  // allowed を id で並べ、scaled に印を書いたタイプ: allowed に無い絵は選ばず、断らない
  const listed = withDrawing(
    { slide: { allowed: [CAT], background: true, scaled: { items: [{ capability: ART }], scale: 1 } } },
    items,
  )
  expect(problemsOf(listed)).toEqual([])
  expect(buildCoreCatalog(listed).pageTypes.get(DRAWING)?.slide?.scaled?.items).toEqual([CAT])
  // id で書いた物が allowed に無ければ E433
  const named = withDrawing(
    { slide: { allowed: [CAT], background: true, scaled: { items: [whale.id], scale: 1 } } },
    items,
  )
  expect(problemsOf(named)).toContain("E433")
  // ビルトインの図面の背景: 外の絵も並び、置いた物は拡大率を持つ
  const drawing = buildCoreCatalog(withDrawing({ slide: DRAWING_TYPE.slide }, items)).pageTypes.get(DRAWING)
  expect(drawing?.slide?.scaled?.items.at(-1)).toBe(whale.id)
  const placed = { id: "w", item: whale.id, x: 0, y: 0, w: 64, h: 80, scale: 1, props: {} }
  expect(slideShapeSchema(drawing!, whale as ShapeItemDef).safeParse(placed).success).toBe(true)
})

test("印が形でないアイテムを選べば E069", () => {
  const line = BUILTIN_PARTS.items.find(i => i.id === "@matomezu/line:connector-line") as ItemDef
  const parts = withDrawing({ items: { allowed: [{ capability: ART }] } }, [
    ...BUILTIN_PARTS.items,
    { ...line, id: "@ex/odd:connector-odd", capabilities: [...line.capabilities, ART] },
  ])
  expect(problemsOf(parts)).toContain("E069")
})

// ページの型: 図面は印で選んだ絵のシェイプを置け、フローチャートは id で並べた物を置ける。どちらも並べていない物は置けない
type ItemOn<T extends PageTypeId> = NonNullable<PageOf<T>["items"]>[number]["item"]
export const drawingArt: ItemOn<"@matomezu/drawing:drawing"> = "@matomezu/art:shape-cat"
export const flowchartArt: ItemOn<"@matomezu/flowchart:flowchart"> = "@matomezu/art:shape-cat"
// @ts-expect-error 図面は描画シェイプ（slide の文字）を選んでいない
export const drawingRow: ItemOn<"@matomezu/drawing:drawing"> = "@matomezu/slide:slide-text"

// ほかのプラグインが持つテーマキーを名指す（borrowedTokens）: 台帳アセンブルが確かめる。追加プラグイン @ex/pic の形で試す
const exItem = (id: string, more: Pick<Partial<ItemDef>, "borrowedTokens" | "tokens">): ItemDef =>
  ({
    ...(BUILTIN_PARTS.items.find(i => i.id === CAT) as ItemDef),
    id,
    borrowedTokens: [],
    tokens: [],
    ...more,
  }) as ItemDef
const withItems = (...items: ItemDef[]) => problemsOf({ ...BUILTIN_PARTS, items: [...BUILTIN_PARTS.items, ...items] })
const ITEM_TOKEN = (BUILTIN_PARTS.items.find(i => i.tokens.length > 0) as ItemDef).tokens[0]?.id as string

test("名指せるのはプラグインが持つテーマキーだけ（E157）、自分のプラグインの物は名指さない（E158）", () => {
  expect(withItems(exItem("@ex/pic:a", { borrowedTokens: ["@matomezu/base:art-fill"] }))).toEqual([])
  expect(withItems(exItem("@ex/pic:a", { borrowedTokens: ["@matomezu/base:nothing"] }))).toEqual(["E157"])
  // アイテムが宣言したテーマキーは、プラグインが持つ物でない
  expect(withItems(exItem("@ex/pic:a", { borrowedTokens: [ITEM_TOKEN] }))).toEqual(["E157"])
  const parts = { ...BUILTIN_PARTS, tokens: [...BUILTIN_PARTS.tokens, { id: "@ex/pic:ink", value: "#000" }] }
  expect(
    problemsOf({ ...parts, items: [...parts.items, exItem("@ex/pic:a", { borrowedTokens: ["@ex/pic:ink"] })] }),
  ).toEqual(["E158"])
})

test("名指したテーマキーの短い名前は、同じプラグインのテーマキーとも、同じプラグインのほかの定義が名指した別の物ともぶつけない（E159）", () => {
  const borrows = exItem("@ex/pic:a", { borrowedTokens: ["@matomezu/base:art-fill"] })
  // 同じプラグインのほかのアイテムが、同じ短い名前を宣言している
  expect(withItems(borrows, exItem("@ex/pic:b", { tokens: [{ id: "@ex/pic:art-fill", value: "#000" }] }))).toEqual([
    "E159",
  ])
  // 同じ id を名指すのはぶつからない
  expect(withItems(borrows, exItem("@ex/pic:b", { borrowedTokens: ["@matomezu/base:art-fill"] }))).toEqual([])
})
