// 最大化・元に戻すで動いている間の決め事（taskboard/board の maximize-motion.ts）: 動きの始まりと終わり・切り替えたレーン・中身を描かないチケットカード
import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/plugin-api"
import {
  laneInMotion,
  lanesSettledAt,
  movedTo,
  outOfReach,
  runsOf,
  settledAt,
  stillAt,
} from "../../../web/src/plugins/taskboard/board/maximize-motion"

test("最大化が替わると動き始め、その切り替えの終わりで止まる", () => {
  const still = stillAt(NO_STATE)
  expect(movedTo(still, NO_STATE)).toBe(still)
  const board = movedTo(still, { board: "a" })
  expect(board.moving).toBe(true)
  expect(board.lanes).toEqual([])
  // 同じ所の最大化は、物が替わっても動きではない
  expect(movedTo(board, { board: "a" })).toBe(board)
  const ended = settledAt(board, board.seq)
  expect(ended.moving).toBe(false)
  expect(movedTo(ended, { board: "a" })).toBe(ended)
})

test("動く途中でもう一度切り替えると、前の終わりでは止まらず、切り替えたレーンを全部持つ", () => {
  const x = movedTo(stillAt(NO_STATE), { board: "a", lane: "x" })
  expect(x.lanes).toEqual([laneInMotion("a", "x")])
  const back = movedTo(x, NO_STATE)
  expect(back.lanes).toEqual([laneInMotion("a", "x")])
  expect(settledAt(back, x.seq)).toBe(back)
  const y = movedTo(back, { board: "b", lane: "y" })
  expect(y.lanes).toEqual([laneInMotion("a", "x"), laneInMotion("b", "y")])
  // レーンが先に止まり、ほかのタスクボードはまだ動いている
  expect(lanesSettledAt(y, x.seq)).toBe(y)
  expect(lanesSettledAt(y, y.seq)).toMatchObject({ moving: true, lanes: [] })
  expect(settledAt(y, y.seq)).toMatchObject({ moving: false, lanes: [] })
})

test("中身を描かないのは、伸びたあとの高さでも見えないカードだけ", () => {
  const view = { top: 100, bottom: 500 }
  const far = (top: number) => outOfReach({ top, bottom: top + 30 }, view, 1000)
  expect(far(200)).toBe(false)
  expect(far(1400)).toBe(false) // 窓の高さまで伸びると見える
  expect(far(1501)).toBe(true)
  expect(far(-930)).toBe(false) // 下の端までスクロールしていると、伸びたときに上のカードも出る
  expect(far(-931)).toBe(true)
})

test("続けて休ませるカードを、1 つのまとまりにする", () => {
  expect(runsOf([])).toEqual([])
  expect(runsOf([true, true, false, true, false, false, true, true, true])).toEqual([
    { first: 0, last: 1 },
    { first: 3, last: 3 },
    { first: 6, last: 8 },
  ])
})
