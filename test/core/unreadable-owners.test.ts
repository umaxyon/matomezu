// 読めない物の持ち主: 読めない物のフォルダの物 1 つを、原因の定義のプラグインに結ぶ（設定画面の追加プラグインの行に出すため）

import { describe, expect, test } from "bun:test"
import { unreadableCodeOf } from "../../web/src/core/book-read"
import { unreadableOwners } from "../../web/src/core/unreadable-owners"
import { drawingPage, SLIDE, testPage } from "../lineup"
import { CORE_CATALOG } from "../support"

const BOX = "@matomezu/box:shape-nest-box"
const CAT = "@matomezu/art:shape-cat"
const LINE = "@matomezu/line:connector-line"
const ROUTE = "@matomezu/line:line-route"
const FLOW = "@matomezu/base:print-preview-flow"
const box = (id: string, rest: object = {}) => ({
  id,
  item: BOX,
  x: 0,
  y: 0,
  props: {},
  blocks: [{ id: `${id}-b0`, text: id }],
  ...rest,
})

// ページ 1 枚 page の訳を確かめ、その訳での持ち主（outermost なら、ブックの外のページ 1 枚として。でなければブックかバインダの中のページとして）
const ownersOfPage = (page: object, outermost = true) => {
  const code = unreadableCodeOf(CORE_CATALOG, page, outermost)
  expect(code).not.toBeNull()
  return [...unreadableOwners(CORE_CATALOG, { kind: "page", code: code!, row: page, outermost }, () => undefined)]
}

describe("読めないページの持ち主", () => {
  test("タイプが機能台帳に無い（W027）: タイプの持ち主", () => {
    expect(ownersOfPage({ ...drawingPage("p1"), type: "@foo/stamps:board" })).toEqual(["@foo/stamps"])
  })

  test("置いたアイテムの項目が形に合わない（W028）: そのアイテムの持ち主（子の形も）", () => {
    expect(ownersOfPage(drawingPage("p1", { items: [box("a", { props: { bogus: 1 } })] }))).toEqual(["@matomezu/box"])
    const child = { id: "c", item: CAT, x: 0, y: 0, props: { bogus: 1 } }
    expect(ownersOfPage(drawingPage("p1", { items: [box("a", { shapes: [child] })] }))).toEqual(["@matomezu/art"])
  })

  test("タイプが選んでいないアイテム（W028）: タイプの持ち主", () => {
    const stranger = { id: "s", item: "@matomezu/slide:slide-text", x: 0, y: 0, props: {} }
    expect(ownersOfPage(drawingPage("p1", { items: [stranger] }))).toEqual(["@matomezu/drawing"])
  })

  test("アイテムでない所が形に合わない（W028）: タイプの持ち主", () => {
    expect(ownersOfPage({ ...drawingPage("p1"), items: "x" })).toEqual(["@matomezu/drawing"])
  })

  test("設定の項目の値が形に合わない（W028）: その項目の持ち主。タイプが選ばなくなったページの項目は、タイプの持ち主", () => {
    expect(ownersOfPage(drawingPage("p1", { settings: { [ROUTE]: 123 } } as never))).toEqual(["@matomezu/line"])
    expect(ownersOfPage(drawingPage("p1", { settings: { "@matomezu/tree:grow": "up" } } as never))).toEqual([
      "@matomezu/drawing",
    ])
    // ステージエントリの項目は、ブックの外のページ 1 枚なら持てる。ブックの中のページが持てば、その項目の持ち主
    expect(
      unreadableCodeOf(CORE_CATALOG, drawingPage("p1", { settings: { [FLOW]: "column" } } as never), true),
    ).toBeNull()
    expect(ownersOfPage(drawingPage("p1", { settings: { [FLOW]: "column" } } as never), false)).toEqual([
      "@matomezu/base",
    ])
  })

  test("つなぐものの決まりを破る（W029。線の端が無い）: つなぐものの持ち主", () => {
    const line = { id: "l", item: LINE, from: "a", to: "b", props: {} }
    expect(ownersOfPage(drawingPage("p1", { items: [line] }))).toEqual(["@matomezu/line"])
  })

  test("まとまるタイプのページをバインダの外（ブックの並びに直にか、ブックの外）に置く（W029）: タイプの持ち主", () => {
    // バインダの外に置けないのは、バインダの外のページを読む所（judgeLoosePage）が足す決まりで、ページ 1 枚の訳には出ない
    const row = testPage(SLIDE, "s1")
    expect(unreadableCodeOf(CORE_CATALOG, row, true)).toBeNull()
    expect([
      ...unreadableOwners(CORE_CATALOG, { kind: "page", code: "W029", row, outermost: true }, () => undefined),
    ]).toEqual(["@matomezu/slide-page"])
  })
})

describe("読めないバインダの持ち主", () => {
  test("入れるタイプが機能台帳に無い（W027）: そのタイプの持ち主", () => {
    const row = { folderRole: "binder", id: "f1", title: "F", pageType: "@foo/stamps:board", lineup: [] }
    expect([
      ...unreadableOwners(CORE_CATALOG, { kind: "binder", code: "W027", row, outermost: true }, () => undefined),
    ]).toEqual(["@foo/stamps"])
  })

  test("中のページが読めない: そのページの持ち主", () => {
    const page = testPage(SLIDE, "s1", {
      slide: [{ id: "t", item: "@matomezu/slide:slide-text", props: { bogus: 1 } }],
    } as never)
    const row = { folderRole: "binder", id: "f1", title: "F", pageType: SLIDE, lineup: [{ kind: "page", id: "s1" }] }
    const owners = unreadableOwners(CORE_CATALOG, { kind: "binder", code: "W028", row, outermost: true }, id =>
      id === "s1" ? page : undefined,
    )
    expect([...owners]).toEqual(["@matomezu/slide"])
  })

  test("ブックの中のバインダが設定の項目を持つ（W028。形に合う値でも）: その項目の持ち主", () => {
    const row = {
      folderRole: "binder",
      id: "f1",
      title: "F",
      pageType: SLIDE,
      lineup: [],
      settings: { [FLOW]: "column" },
    }
    expect([
      ...unreadableOwners(CORE_CATALOG, { kind: "binder", code: "W028", row, outermost: false }, () => undefined),
    ]).toEqual(["@matomezu/base"])
  })

  test("ステージエントリの設定の項目の値が形に合わない（W028）: その項目の持ち主", () => {
    const row = { folderRole: "binder", id: "f1", title: "F", pageType: SLIDE, lineup: [], settings: { [FLOW]: 5 } }
    expect([
      ...unreadableOwners(CORE_CATALOG, { kind: "binder", code: "W028", row, outermost: true }, () => undefined),
    ]).toEqual(["@matomezu/base"])
  })
})

describe("ブックごと読めないブックの持ち主", () => {
  test("設定の項目の値が形に合わない（W005）: その項目の持ち主", () => {
    const row = { id: "b1", settings: { [FLOW]: 5 } }
    expect([
      ...unreadableOwners(CORE_CATALOG, { kind: "book", code: "W005", row, outermost: true }, () => undefined),
    ]).toEqual(["@matomezu/base"])
  })

  test("設定の項目に依らずに形に合わない（W005）・並びの決まりを守らない（W006）: 持ち主が無い", () => {
    for (const code of ["W005", "W006"] as const)
      expect(
        unreadableOwners(CORE_CATALOG, { kind: "book", code, row: { id: "b1" }, outermost: true }, () => undefined)
          .size,
      ).toBe(0)
  })
})

test("読めるページは、訳が無い", () => {
  expect(unreadableCodeOf(CORE_CATALOG, drawingPage("p1", { items: [box("a")] }), true)).toBeNull()
})
