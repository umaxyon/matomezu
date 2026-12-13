// クロンダイクの決まり: 配る・めくる・置ける所・動かす・点数・行き先
import { expect, test } from "bun:test"
import {
  autoTarget,
  canPlace,
  deal,
  drawStock,
  move,
  POINTS,
  type Table,
  tableText,
  won,
} from "../../klondike/game/rules"

const c = (rank: number, suit: number) => suit * 13 + rank - 1
const empty = (): Table => ({
  stock: [],
  waste: [],
  foundations: [[], [], [], []],
  tableau: Array.from({ length: 7 }, () => ({ down: [], up: [] })),
})

test("配る: 列 i に裏 i 枚と表 1 枚、残り 24 枚が山札。同じ種なら同じ盤", () => {
  const t = deal(7)
  expect(t.tableau.map(col => [col.down.length, col.up.length])).toEqual([0, 1, 2, 3, 4, 5, 6].map(i => [i, 1]))
  expect(t.stock.length).toBe(24)
  const all = [...t.stock, ...t.tableau.flatMap(col => [...col.down, ...col.up])].sort((a, b) => a - b)
  expect(all).toEqual(Array.from({ length: 52 }, (_, i) => i))
  expect(deal(7)).toEqual(t)
  expect(deal(8)).not.toEqual(t)
})

test("めくる: 3 枚ずつなら上から 3 枚。空になったら戻して点数を引く", () => {
  const t = { ...empty(), stock: [c(1, 0), c(2, 0), c(3, 0), c(4, 0)] }
  const a = drawStock(t, 3)
  if (typeof a === "string") throw new Error(a)
  expect(a.table.waste).toEqual([c(4, 0), c(3, 0), c(2, 0)])
  const b = drawStock(a.table, 3)
  if (typeof b === "string") throw new Error(b)
  const r = drawStock(b.table, 3)
  if (typeof r === "string") throw new Error(r)
  expect(r.table.stock).toEqual([c(1, 0), c(2, 0), c(3, 0), c(4, 0)])
  expect(r.points).toBe(POINTS.recycle[3])
  expect(typeof drawStock(empty(), 1)).toBe("string")
})

test("置ける所: 台札は A から同じマーク、列は色違いで 1 つ下、空の列は K だけ", () => {
  const t = empty()
  t.foundations[0] = [c(1, 0)]
  t.tableau[0] = { down: [], up: [c(8, 1)] }
  expect(canPlace(t, c(2, 0), "f0")).toBe(true)
  expect(canPlace(t, c(2, 2), "f0")).toBe(false)
  expect(canPlace(t, c(1, 3), "f1")).toBe(true)
  expect(canPlace(t, c(7, 0), "t0")).toBe(true)
  expect(canPlace(t, c(7, 3), "t0")).toBe(false)
  expect(canPlace(t, c(13, 3), "t1")).toBe(true)
  expect(canPlace(t, c(12, 3), "t1")).toBe(false)
})

test("動かす: 列の表がなくなれば裏をめくって点数を足す。台札から戻すと引く", () => {
  const t = empty()
  t.tableau[0] = { down: [c(5, 2)], up: [c(7, 0), c(6, 1)] }
  t.tableau[1] = { down: [], up: [c(8, 1)] }
  const r = move(t, "t0", "t1", 2)
  if (typeof r === "string") throw new Error(r)
  expect(r.table.tableau[1]?.up).toEqual([c(8, 1), c(7, 0), c(6, 1)])
  expect(r.table.tableau[0]).toEqual({ down: [], up: [c(5, 2)] })
  expect(r.points).toBe(POINTS.turnOver)
  const f = { ...empty(), foundations: [[c(1, 0), c(2, 0)], [], [], []] }
  f.tableau[0] = { down: [], up: [c(3, 1)] }
  const back = move(f, "f0", "t0")
  if (typeof back === "string") throw new Error(back)
  expect(back.points).toBe(POINTS.foundationToTableau)
  expect(typeof move(t, "t0", "f0", 2)).toBe("string")
  expect(typeof move(t, "stock", "t1")).toBe("string")
})

test("行き先: 台札が先、次に空でない列", () => {
  const t = empty()
  t.waste = [c(1, 2)]
  expect(autoTarget(t, "waste", 1)).toBe("f0")
  t.waste = [c(12, 1)]
  t.tableau[3] = { down: [], up: [c(13, 0)] }
  expect(autoTarget(t, "waste", 1)).toBe("t3")
  t.waste = [c(5, 1)]
  expect(autoTarget(t, "waste", 1)).toBeUndefined()
})

test("勝ち: 台札が 4 つとも K まで。盤の文は裏の札を見せない", () => {
  const t = empty()
  t.foundations = [0, 1, 2, 3].map(s => Array.from({ length: 13 }, (_, r) => c(r + 1, s)))
  expect(won(t)).toBe(true)
  const d = deal(3)
  expect(won(d)).toBe(false)
  const text = tableText(d)
  expect(text).toContain("stock: 24 face-down cards")
  expect(text.split("\n").find(l => l.startsWith("t6:"))).toMatch(/^t6: (## ){6}\S+$/)
})
