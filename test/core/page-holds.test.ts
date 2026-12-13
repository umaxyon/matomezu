// どのタイプのページにもかかる決まり（pageHolds）: ページの中の物の id が重ならない・つなぐものの端が同じページの形を指す。
// 決まりは perform（holds）と読む所（checkBooks）が同じ関数で見るので、ブックの holds と読めるかの両方で確かめる
import { describe, expect, test } from "bun:test"
import { holds } from "../../web/src/core/book"
import { checkBooks } from "../../web/src/core/book-read"
import type { CoreCatalog } from "../../web/src/core/core-catalog"
import { boxData as boxOf, NEST_BOX } from "../boxes"
import { drawingPage, testBook } from "../lineup"
import { CORE_CATALOG } from "../support"

const LINE = "@matomezu/line:connector-line"

// 内包ボックス（図面のページが置ける形。label があれば中身のブロックを 1 つ持ち、その id は <箱の id>-b0）
const boxData = (id: string, x: number, y: number, label = "") => ({ ...boxOf(id, x, y, label), item: NEST_BOX })

const book = (items: object[], fields: Record<string, unknown> = {}) =>
  testBook("b1", "T", [drawingPage("p1", { title: "P", items, ...fields } as never)])
const nest = (id: string, shapes: object[]) => ({ id, item: NEST_BOX, x: 0, y: 0, props: {}, shapes })
const line = (id: string, from: string, to: string) => ({ id, item: LINE, from, to, props: {} })

// 書けるか（perform の確かめの holds）と、読めるか（読む所の checkBooks）
const judged = (catalog: CoreCatalog, items: object[]) => {
  const b = book(items)
  return { holds: holds(catalog, b), read: checkBooks(catalog, [b]).books.length === 1 }
}

describe("ページの中の物の id は重ならない", () => {
  const cases: [string, object[], boolean][] = [
    ["重ならない", [boxData("a", 0, 0, "A"), boxData("b", 100, 0, "B"), line("l", "a", "b")], true],
    ["形どうしが重なる", [boxData("a", 0, 0), boxData("a", 100, 0)], false],
    ["子の形と外の形が重なる", [nest("n", [boxData("a", 10, 10)]), boxData("a", 400, 0)], false],
    ["つなぐものと形が重なる", [boxData("a", 0, 0), boxData("b", 100, 0), line("a", "a", "b")], false],
    ["形の中身の物と形が重なる", [boxData("a", 0, 0, "A"), boxData("a-b0", 100, 0)], false],
  ]
  for (const [name, items, ok] of cases)
    test(name, () => expect(judged(CORE_CATALOG, items)).toEqual({ holds: ok, read: ok }))
})

describe("つなぐものの端は、同じページの形を指す", () => {
  // 関係の決まり（holds）を書かないつなぐものでも、土台が端を見る
  const lineDef = CORE_CATALOG.items.get(LINE)
  const items = new Map(CORE_CATALOG.items)
  if (lineDef) items.set(LINE, { ...lineDef, holds: undefined } as never)
  const noHolds = { ...CORE_CATALOG, items } as CoreCatalog

  const cases: [string, object[], boolean][] = [
    ["両端が在る", [boxData("a", 0, 0), boxData("b", 100, 0), line("l", "a", "b")], true],
    ["端が子の形", [nest("n", [boxData("a", 10, 10)]), boxData("b", 400, 0), line("l", "a", "b")], true],
    ["終点が無い", [boxData("a", 0, 0), line("l", "a", "gone")], false],
    ["始点が無い", [boxData("b", 0, 0), line("l", "gone", "b")], false],
  ]
  for (const [name, list, ok] of cases)
    test(name, () => {
      expect(lineDef).toBeDefined()
      expect(judged(noHolds, list)).toEqual({ holds: ok, read: ok })
    })

  test("機能台帳に無いつなぐものの端は見ない", () => {
    const unknown = { id: "l", item: "@x/y:connector", from: "a", to: "gone", props: {} }
    expect(holds(CORE_CATALOG, book([boxData("a", 0, 0), unknown]))).toBe(true)
  })
})
