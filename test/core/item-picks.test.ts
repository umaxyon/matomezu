// タイプがアイテムをケイパビリティの印でも選ぶ（items.allowed・slide.allowed の { capability }）: 台帳アセンブルが、印の場所に、
// そのケイパビリティを持つ形を機能台帳の順で広げる（並べた物は二度入れない）。形でない物を選べば E069

import { expect, test } from "bun:test"
import type { PageTypeId } from "../../web/src/core/catalog"
import { buildCoreCatalog, type CoreCatalogInput } from "../../web/src/core/core-catalog"
import type { ItemDef } from "../../web/src/core/def/item"
import type { ItemPick, PageTypeDef } from "../../web/src/core/def/page-type"
import type { PageOf } from "../../web/src/core/schema/book"
import { ARTS } from "../../web/src/plugins/items/art/art"
import { ON_SLIDE_CHECK } from "../../web/src/plugins/items/slide/check"
import { DRAWING as DRAWING_TYPE } from "../../web/src/plugins/page-types/drawing/drawing"
import { DRAWING, FLOWCHART } from "../lineup"
import { BUILTIN_PARTS, CORE_CATALOG, pageTypeOf } from "../support"

const ART = "@matomezu/base:art"
const ART_IDS = ARTS.map(a => a.item.id)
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
    ...ART_IDS,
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
    "@ex/pictures:shape-whale",
    "@matomezu/line:connector-line",
  ])
})

test("slide.allowed にも印を書け、広げた並びにケイパビリティ on-slide の確かめがかかる", () => {
  const onSlide = BUILTIN_PARTS.items.filter(i => i.capabilities.includes("@matomezu/slide:on-slide")).map(i => i.id)
  const catalog = buildCoreCatalog(
    withDrawing({ slide: { allowed: [{ capability: "@matomezu/slide:on-slide" }], background: true } }),
  )
  expect(catalog.pageTypes.get(DRAWING)?.slide?.allowed).toEqual(onSlide)
  // on-slide でない形（回せる印だけを持つ形）を印で選べば、広げた並びの確かめ（slide の台帳アセンブルのときの確かめ）で断る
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
