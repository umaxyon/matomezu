// ストーリーの地図の決め事: 空いた目・動かせる目・点のある目・矢印の両端・全体を見せる倍率と位置、タスクボードが見せる物とそのチケット・チケットの右クリックで替える先・ボードにチケットが並ぶか・替えるときの向き・矢印の組・進捗の数・ストーリーの様子と閉じられるか

import { expect, test } from "bun:test"
import {
  arrowRoute,
  CARD_H,
  CARD_W,
  CELL_H,
  CELL_W,
  cardRect,
  cellAt,
  fitView,
  nearRoute,
  SIDE_W,
  sideWidthAt,
  ZOOM_MAX,
  ZOOM_MIN,
} from "../../../web/src/plugins/taskboard/story/map-geometry"
import {
  arrowLinesOf,
  arrowsAt,
  arrowsOf,
  finishable,
  laneCountsOf,
  PROJECT_BOARD_SHOWN,
  pieSlicesOf,
  progressOf,
  STORY_MAP_SHOWN,
  type StoryState,
  shownBoardOf,
  slideFrom,
  storyBoardOf,
  storyStateOf,
  switchedBoard,
  ticketsOfBoard,
  withShownBoard,
  withTicketsShown,
} from "../../../web/src/plugins/taskboard/story/shown"
import type { Story } from "../../../web/src/plugins/taskboard/story/story"
import {
  arrowShape,
  blockedArrows,
  type Cell,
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

test("点のある目は面の中に収め、カードは目の真ん中", () => {
  expect(cellAt(CELL_W * 2 + 1, CELL_H + 1)).toEqual({ x: 2, y: 1 })
  expect(cellAt(-10, 1e6)).toEqual({ x: 0, y: STORY_MAP_ROWS - 1 })
  const r = cardRect({ x: 1, y: 0 })
  expect(r).toEqual({ x: CELL_W + (CELL_W - CARD_W) / 2, y: (CELL_H - CARD_H) / 2, w: CARD_W, h: CARD_H })
})

test("矢印の形: 同じ行か列はまっすぐ、隣の列は列の間で折れ、離れた列は L 字。カードの上は通らず、通れなければ引けない", () => {
  const at = (x: number, y: number) => ({ x, y })
  const cases: [string, Cell, Cell, Cell[], string | undefined][] = [
    ["右の隣", at(0, 0), at(1, 0), [], "straight"],
    ["真下", at(0, 0), at(0, 2), [], "straight"],
    ["同じ行で間にカード", at(0, 0), at(2, 0), [at(1, 0)], undefined],
    ["同じ列で間にカード", at(0, 0), at(0, 2), [at(0, 1)], undefined],
    ["隣の列の 1 行下", at(0, 0), at(1, 1), [], "step"],
    ["左の隣の列の 2 行上", at(3, 2), at(2, 0), [at(3, 1)], "step"],
    ["離れた列は元の下から", at(0, 0), at(2, 1), [at(1, 0)], "down-first"],
    ["下が塞がれば元の横から", at(0, 0), at(2, 1), [at(0, 1)], "side-first"],
    ["どちらも塞がれば引けない", at(0, 0), at(2, 1), [at(0, 1), at(1, 0)], undefined],
  ]
  for (const [name, from, to, others, shape] of cases)
    expect([name, arrowShape(from, to, [from, to, ...others])]).toEqual([name, shape])
})

test("矢印の道筋: 縁から縁へ。隣の列は 2 つの列の間の真ん中で折れ、L 字は元の下から出て先の横へ入る", () => {
  const a = cardRect({ x: 0, y: 0 })
  const b = cardRect({ x: 1, y: 1 })
  const c = cardRect({ x: 2, y: 1 })
  const ay = a.y + a.h / 2
  const by = b.y + b.h / 2
  expect(arrowRoute({ x: 0, y: 0 }, { x: 1, y: 0 }, "straight")).toEqual([
    { x: a.x + a.w, y: ay },
    { x: CELL_W + (CELL_W - CARD_W) / 2, y: ay },
  ])
  expect(arrowRoute({ x: 0, y: 0 }, { x: 1, y: 1 }, "step")).toEqual([
    { x: a.x + a.w, y: ay },
    { x: CELL_W, y: ay },
    { x: CELL_W, y: by },
    { x: b.x, y: by },
  ])
  expect(arrowRoute({ x: 0, y: 0 }, { x: 2, y: 1 }, "down-first")).toEqual([
    { x: a.x + a.w / 2, y: a.y + a.h },
    { x: a.x + a.w / 2, y: by },
    { x: c.x, y: by },
  ])
  const route = arrowRoute({ x: 0, y: 0 }, { x: 1, y: 1 }, "step")
  expect(nearRoute(route, { x: CELL_W + 4, y: (ay + by) / 2 }, 6)).toBe(true)
  expect(nearRoute(route, { x: CELL_W + 20, y: (ay + by) / 2 }, 6)).toBe(false)
})

test("地図の線: 両向きは 1 本で両端に矢じり、塞がれた矢印は描かない。押した所を通る線の、外せる矢印を全部選ぶ", () => {
  // a→b・b→a（両向き）、a→c と d→c は c の左の列の間で合流、e→f は g に塞がれる
  const stories = [
    story("a", 0, 0, ["b", "c"]),
    story("b", 0, 1, ["a"]),
    story("c", 1, 2),
    story("d", 0, 3, ["c"]),
    story("e", 3, 0, ["f"]),
    story("g", 3, 1),
    story("f", 3, 2),
  ]
  const lines = arrowLinesOf(stories)
  expect(lines.map(l => [l.key, l.both, l.arrows.length])).toEqual([
    ["a>b", true, 2],
    ["a>c", false, 1],
    ["d>c", false, 1],
  ])
  // c の左の列の間（x = CELL_W）の、c の行の高さ: a→c と d→c の両方が通る
  const merge = { x: CELL_W, y: 2 * CELL_H + CELL_H / 2 }
  expect(arrowsAt(lines, merge, 6, new Set(["a", "d"]))).toEqual([
    { from: "a", to: "c" },
    { from: "d", to: "c" },
  ])
  expect(arrowsAt(lines, merge, 6, new Set(["d"]))).toEqual([{ from: "d", to: "c" }])
})

test("カードに塞がれた矢印を見つける（カードを動かした・足したあとに外す物）", () => {
  const stories = [story("g", 0, 0, ["j", "k"]), story("h", 0, 1), story("j", 0, 2), story("k", 1, 0)]
  expect(blockedArrows(stories)).toEqual([{ from: "g", to: "j" }])
})

test("見せる物は、覚えていなければプロジェクトボード。無くなったストーリーのボードもプロジェクトボード", () => {
  const stories = [story("a", 0, 0)]
  expect(shownBoardOf(undefined, stories)).toEqual(PROJECT_BOARD_SHOWN)
  expect(shownBoardOf(STORY_MAP_SHOWN, stories)).toEqual(STORY_MAP_SHOWN)
  expect(shownBoardOf(PROJECT_BOARD_SHOWN, stories)).toEqual(PROJECT_BOARD_SHOWN)
  expect(shownBoardOf({ kind: "story", story: "a" }, stories)).toEqual({ kind: "story", story: "a" })
  expect(shownBoardOf({ kind: "story", story: "gone" }, stories)).toEqual(PROJECT_BOARD_SHOWN)
  const tickets = [{ id: "1", story: "a" }, { id: "2" }]
  expect(ticketsOfBoard(tickets, { kind: "story", story: "a" }).map(t => t.id)).toEqual(["1"])
  expect(ticketsOfBoard(tickets, PROJECT_BOARD_SHOWN).map(t => t.id)).toEqual(["1", "2"])
})

test("チケットの右クリックのストーリーのボードは、そのストーリーの物。ストーリー無し・無いストーリー・ほかのプロジェクトのストーリーは無い", () => {
  const stories = [story("a", 0, 0), { ...story("other", 1, 0), project: "q" }]
  expect(storyBoardOf({ project: "p", story: "a" }, stories)).toEqual({ kind: "story", story: "a" })
  for (const s of [undefined, "gone", "other"])
    expect(storyBoardOf({ project: "p", story: s }, stories)).toBeUndefined()
})

test("チケットの右クリックで替える先は、今見せている物でない物だけ", () => {
  const a = { kind: "story", story: "a" } as const
  expect(switchedBoard(PROJECT_BOARD_SHOWN, STORY_MAP_SHOWN)).toEqual(PROJECT_BOARD_SHOWN)
  expect(switchedBoard(PROJECT_BOARD_SHOWN, PROJECT_BOARD_SHOWN)).toBeUndefined()
  expect(switchedBoard(STORY_MAP_SHOWN, a)).toEqual(STORY_MAP_SHOWN)
  expect(switchedBoard(a, { kind: "story", story: "b" })).toEqual(a)
  expect(switchedBoard(a, a)).toBeUndefined()
  expect(switchedBoard(undefined, PROJECT_BOARD_SHOWN)).toBeUndefined()
})

test("チケットのカードが並ばないプロジェクトだけをプロジェクトボードにする（並ぶのはプロジェクトボードとそのストーリーのボード）。チケットの無いプロジェクトは触らない", () => {
  const a = { kind: "story", story: "a" } as const
  const now = { p: a, q: STORY_MAP_SHOWN, r: a }
  // 同じストーリーのボード・プロジェクトボードには並ぶので、そのまま
  expect(withTicketsShown(now, [{ project: "p", story: "a" }])).toBe(now)
  expect(withTicketsShown({ p: PROJECT_BOARD_SHOWN }, [{ project: "p" }])).toEqual({ p: PROJECT_BOARD_SHOWN })
  // 別のストーリー・ストーリー無しのチケットは、ストーリーのボードに並ばない（1 つでも並ばなければ替える）
  expect(
    withTicketsShown(now, [
      { project: "p", story: "a" },
      { project: "p", story: "b" },
    ]),
  ).toEqual({
    ...now,
    p: PROJECT_BOARD_SHOWN,
  })
  expect(withTicketsShown(now, [{ project: "r" }])).toEqual({ ...now, r: PROJECT_BOARD_SHOWN })
  // ストーリーの地図・覚えていないプロジェクトにも並ばない
  expect(withTicketsShown(now, [{ project: "q", story: "a" }])).toEqual({ ...now, q: PROJECT_BOARD_SHOWN })
  expect(withTicketsShown(now, [{ project: "s", story: "a" }])).toEqual({ ...now, s: PROJECT_BOARD_SHOWN })
  expect(withShownBoard({ p: STORY_MAP_SHOWN, q: PROJECT_BOARD_SHOWN }, "p", a)).toEqual({
    p: a,
    q: PROJECT_BOARD_SHOWN,
  })
})

test("替えるとき、上の段（プロジェクトボード・ストーリーのボード・ストーリーの地図の順）へは上から、下の段へは下から入る。ストーリーのボードどうしは滑らせない", () => {
  const s1 = { kind: "story", story: "a" } as const
  expect(slideFrom(STORY_MAP_SHOWN, PROJECT_BOARD_SHOWN)).toBe("above")
  expect(slideFrom(STORY_MAP_SHOWN, s1)).toBe("above")
  expect(slideFrom(PROJECT_BOARD_SHOWN, STORY_MAP_SHOWN)).toBe("below")
  expect(slideFrom(s1, STORY_MAP_SHOWN)).toBe("below")
  expect(slideFrom(s1, PROJECT_BOARD_SHOWN)).toBe("above")
  expect(slideFrom(PROJECT_BOARD_SHOWN, s1)).toBe("below")
  expect(slideFrom(s1, { kind: "story", story: "b" })).toBe("none")
})

test("右の枠の幅は、境目から右の端まで。狭すぎず、地図の側にも幅を残す", () => {
  expect(sideWidthAt(1000 - SIDE_W, 1000)).toBe(SIDE_W)
  expect(sideWidthAt(950, 1000)).toBe(260)
  expect(sideWidthAt(10, 1000)).toBe(760)
})

test("全体を見せる: ストーリーのある目が全部収まる倍率（刻みに切り下げ、範囲の中）で、真ん中に置く。目が無ければ無い", () => {
  expect(fitView([], { w: 800, h: 600 })).toBeUndefined()
  // 目 (1,1)〜(3,2) は 540×200。窓 800×600 なら 1.48 → 1.4。真ん中に置く
  const f = fitView(
    [
      { x: 1, y: 1 },
      { x: 3, y: 2 },
    ],
    { w: 800, h: 600 },
  )!
  expect(f.zoom).toBe(1.4)
  expect(f.left).toBeCloseTo(CELL_W * 1.4 - (800 - 540 * 1.4) / 2)
  expect(f.top).toBe(0) // 面の上の端より上へはずらさない
  // 狭い窓・1 枚だけの広い窓は、倍率の範囲に収める
  expect(
    fitView(
      [
        { x: 0, y: 0 },
        { x: 20, y: 20 },
      ],
      { w: 300, h: 300 },
    )!.zoom,
  ).toBe(ZOOM_MIN)
  expect(fitView([{ x: 0, y: 0 }], { w: 2000, h: 2000 })!.zoom).toBe(ZOOM_MAX)
})

test("矢印は、元と先のストーリーの組", () => {
  const a = story("a", 0, 0, ["b"])
  const b = story("b", 1, 0, ["a"])
  expect(arrowsOf([a, b]).map(x => `${x.from.id}>${x.to.id}`)).toEqual(["a>b", "b>a"])
})

test("進捗のレーンごとの枚数: レーンの並びの順に、チケットのある物だけ。未分類と無いレーンは未分類に数え、同じ役が続けば 2 つ目を淡く", () => {
  const lane = (id: string) => ({ kind: "lane" as const, id, name: id })
  const project = {
    doneLane: "done",
    workingLane: "doing",
    lanes: [lane("idea"), { kind: "unsorted" as const }, lane("todo"), lane("doing"), lane("done")],
  }
  const at = (...ls: string[]) => ls.map(l => ({ lane: l }))
  const counts = laneCountsOf(at("done", "todo", "gone", "unsorted", "doing", "done"), project)
  expect(counts.map(c => [c.key, c.name, c.role, c.count, c.alt])).toEqual([
    ["unsorted", undefined, "other", 2, false],
    ["todo", "todo", "other", 1, true],
    ["doing", "doing", "working", 1, false],
    ["done", "done", "done", 2, false],
  ])
  expect(progressOf(counts, "done")).toEqual({ all: 6, done: 2 })
  expect(progressOf(laneCountsOf(at("todo"), project), "done")).toEqual({ all: 1, done: 0 })
  const noDone = { workingLane: "doing", lanes: project.lanes }
  expect(progressOf(laneCountsOf(at("done", "doing"), noDone), undefined)).toEqual({ all: 2 })
  expect(laneCountsOf(at("done", "doing"), noDone).map(c => c.role)).toEqual(["working", "other"])
  expect(laneCountsOf([], project)).toEqual([])
})

test("ストーリーの様子と［終了させる］: 作業中から完了までのレーンに 1 枚でも進行中、全部が完了のレーンで閉じられる（完了のレーンが無ければいつも）", () => {
  const lanes = [
    { kind: "lane", id: "todo" },
    { kind: "lane", id: "doing" },
    { kind: "lane", id: "test" },
    { kind: "lane", id: "done" },
    { kind: "lane", id: "after" },
  ] as const
  const withDone = { doneLane: "done", workingLane: "doing", lanes }
  const noDone = { workingLane: "doing", lanes }
  const open = story("s", 0, 0)
  const closed = { ...open, closed: true }
  const at = (...ls: string[]) => ls.map(lane => ({ lane }))
  const rows: [Story, { lane: string }[], typeof withDone | typeof noDone, StoryState, boolean][] = [
    [open, at(), withDone, "not-started", false],
    [open, at("todo"), withDone, "not-started", false],
    [open, at("todo", "doing"), withDone, "in-progress", false],
    [open, at("todo", "test"), withDone, "in-progress", false],
    [open, at("after"), withDone, "not-started", false],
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

test("進捗の円グラフの扇は 12 時から右回りに枚数の割合。1 つだけなら円", () => {
  const c = (key: string, count: number) => ({ key, name: key, role: "other" as const, count, alt: false })
  const [a, b] = pieSlicesOf([c("a", 1), c("b", 1)], 10)
  expect(a!.d.startsWith("M10,10L10,0A10,10 0 0 1 10")).toBe(true)
  expect(a!.d.endsWith(",20Z")).toBe(true)
  expect(b!.d).toMatch(/^M10,10L10(\.0+\d*)?,20A10,10 0 0 1 /)
  expect(pieSlicesOf([c("a", 3)], 10)[0]!.d).toBe("M10,0A10,10 0 1 1 10,20A10,10 0 1 1 10,0Z")
})
