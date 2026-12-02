// ストーリーの地図の決め事: 空いた目・動かせる目・点のある目・矢印の両端、タスクボードが見せる物とそのチケット・矢印の組・進捗の数・ストーリーの様子と閉じられるか

import { expect, test } from "bun:test"
import {
  arrowEnds,
  CARD_H,
  CARD_W,
  CELL_H,
  CELL_W,
  cardRect,
  cellAt,
} from "../../../web/src/plugins/taskboard/story/map-geometry"
import {
  arrowsOf,
  finishable,
  PROJECT_BOARD_SHOWN,
  progressOf,
  STORY_MAP_SHOWN,
  type StoryState,
  shownBoardOf,
  storyStateOf,
  ticketsOfBoard,
} from "../../../web/src/plugins/taskboard/story/shown"
import type { Story } from "../../../web/src/plugins/taskboard/story/story"
import {
  firstFreeCell,
  movableTo,
  STORY_MAP_COLUMNS,
  STORY_MAP_ROWS,
  storyIn,
} from "../../../web/src/plugins/taskboard/story/story-map"

const story = (id: string, x: number, y: number, links: string[] = []): Story => ({
  id,
  project: "p",
  number: 1,
  name: id,
  body: "",
  prompt: "",
  closed: false,
  pos: { x, y },
  links,
  createdAt: "",
  createdBy: { kind: "user" },
  updatedAt: "",
})

test("空いた目は左上から行の順。全部埋まっていれば無い", () => {
  expect(firstFreeCell([])).toEqual({ x: 0, y: 0 })
  expect(
    firstFreeCell([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ]),
  ).toEqual({ x: 1, y: 0 })
  const row = Array.from({ length: STORY_MAP_COLUMNS }, (_, x) => ({ x, y: 0 }))
  expect(firstFreeCell(row)).toEqual({ x: 0, y: 1 })
  const all = Array.from({ length: STORY_MAP_COLUMNS * STORY_MAP_ROWS }, (_, i) => ({
    x: i % STORY_MAP_COLUMNS,
    y: Math.floor(i / STORY_MAP_COLUMNS),
  }))
  expect(firstFreeCell(all)).toBeUndefined()
})

test("動かせるのは、今と違う、ほかのストーリーのいない目だけ", () => {
  const stories = [story("a", 0, 0), story("b", 1, 0)]
  expect(storyIn(stories, { x: 1, y: 0 })?.id).toBe("b")
  expect(storyIn(stories, { x: 2, y: 0 })).toBeUndefined()
  expect(movableTo(stories, "a", { x: 2, y: 0 })).toBe(true)
  expect(movableTo(stories, "a", { x: 0, y: 0 })).toBe(false)
  expect(movableTo(stories, "a", { x: 1, y: 0 })).toBe(false)
  expect(movableTo(stories, "none", { x: 2, y: 0 })).toBe(false)
})

test("点のある目は面の中に収め、カードは目の真ん中。矢印は縁から縁へ", () => {
  expect(cellAt(CELL_W * 2 + 1, CELL_H + 1)).toEqual({ x: 2, y: 1 })
  expect(cellAt(-10, 1e6)).toEqual({ x: 0, y: STORY_MAP_ROWS - 1 })
  const r = cardRect({ x: 1, y: 0 })
  expect(r).toEqual({ x: CELL_W + (CELL_W - CARD_W) / 2, y: (CELL_H - CARD_H) / 2, w: CARD_W, h: CARD_H })
  // 右隣の目へ: 元の右の縁から、先の左の縁まで
  const e = arrowEnds({ x: 0, y: 0 }, { x: 1, y: 0 })
  const a = cardRect({ x: 0, y: 0 })
  expect(e.x1).toBeCloseTo(a.x + a.w)
  expect(e.x2).toBeCloseTo(r.x)
  expect(e.y1).toBeCloseTo(e.y2)
})

test("見せる物は、覚えていなければストーリーの地図。無くなったストーリーのボードもストーリーの地図", () => {
  const stories = [story("a", 0, 0)]
  expect(shownBoardOf(undefined, stories)).toEqual(STORY_MAP_SHOWN)
  expect(shownBoardOf(PROJECT_BOARD_SHOWN, stories)).toEqual(PROJECT_BOARD_SHOWN)
  expect(shownBoardOf({ kind: "story", story: "a" }, stories)).toEqual({ kind: "story", story: "a" })
  expect(shownBoardOf({ kind: "story", story: "gone" }, stories)).toEqual(STORY_MAP_SHOWN)
  const tickets = [{ id: "1", story: "a" }, { id: "2" }]
  expect(ticketsOfBoard(tickets, { kind: "story", story: "a" }).map(t => t.id)).toEqual(["1"])
  expect(ticketsOfBoard(tickets, PROJECT_BOARD_SHOWN).map(t => t.id)).toEqual(["1", "2"])
})

test("矢印は、元と先のストーリーの組。進捗は全部の数と、完了のレーンがあればその数", () => {
  const a = story("a", 0, 0, ["b"])
  const b = story("b", 1, 0, ["a"])
  expect(arrowsOf([a, b]).map(x => `${x.from.id}>${x.to.id}`)).toEqual(["a>b", "b>a"])
  const tickets = [{ lane: "done" }, { lane: "doing" }, { lane: "done" }]
  expect(progressOf(tickets, "done")).toEqual({ all: 3, done: 2 })
  expect(progressOf(tickets, undefined)).toEqual({ all: 3 })
})

test("ストーリーの様子と［終了させる］: 作業中か完了のレーンに 1 枚でも進行中、全部が完了のレーンで閉じられる（完了のレーンが無ければいつも）", () => {
  const lanes = [
    { kind: "lane", id: "todo" },
    { kind: "lane", id: "doing", working: true as const },
    { kind: "lane", id: "done" },
  ]
  const withDone = { doneLane: "done", lanes }
  const noDone = { lanes }
  const open = story("s", 0, 0)
  const closed = { ...open, closed: true }
  const at = (...ls: string[]) => ls.map(lane => ({ lane }))
  const rows: [Story, { lane: string }[], typeof withDone | typeof noDone, StoryState, boolean][] = [
    [open, at(), withDone, "not-started", false],
    [open, at("todo"), withDone, "not-started", false],
    [open, at("todo", "doing"), withDone, "in-progress", false],
    [open, at("todo", "done"), withDone, "in-progress", false],
    [open, at("done", "done"), withDone, "in-progress", true],
    [open, at(), noDone, "not-started", true],
    [open, at("doing"), noDone, "in-progress", true],
    [closed, at("done"), withDone, "closed", false],
    [closed, at(), noDone, "closed", false],
  ]
  for (const [s, tickets, project, state, canFinish] of rows) {
    expect(storyStateOf(s, tickets, project)).toBe(state)
    expect(finishable(s, tickets, project)).toBe(canFinish)
  }
})
