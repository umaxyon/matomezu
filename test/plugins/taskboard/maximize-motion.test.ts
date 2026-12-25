// 最大化・元に戻すで動いている間の決め事（taskboard/board の maximize-motion.ts）: 動きの始まりと終わり・切り替えたレーン
import { expect, test } from "bun:test"
import { NO_STATE } from "../../../web/src/plugin-api"
import { laneInMotion, movedTo, settledAt, stillAt } from "../../../web/src/plugins/taskboard/board/maximize-motion"

test("ボードだけの最大化ではレーンの折り返しを待たない", () => {
  const still = stillAt(NO_STATE)
  expect(movedTo(still, NO_STATE)).toBe(still)
  const board = movedTo(still, { board: "a" })
  expect(board.lanes).toEqual([])
  // 同じ所の最大化は、物が替わっても動きではない
  expect(movedTo(board, { board: "a" })).toBe(board)
  const ended = settledAt(board, board.seq)
  expect(ended).toBe(board)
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
  expect(settledAt(y, y.seq).lanes).toEqual([])
})
