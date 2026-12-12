// 描き方の指針を比べる道具の数え方（eval/drawing/tool/score.ts）
import { expect, test } from "bun:test"
import { insideRuns, score } from "../../eval/drawing/tool/score"
import type { Subject } from "../../eval/drawing/tool/strategy"
import { DRAWING, testPage } from "../lineup"

const ROUNDED = "@matomezu/shape:shape-rounded"
const NEST = "@matomezu/box:shape-nest-box"
const LINE = "@matomezu/line:connector-line"
const box = (id: string, caption: string, x: number, y: number, w = 120, h = 50) => ({
  id,
  item: ROUNDED,
  x,
  y,
  w,
  h,
  props: { caption },
})
const line = (id: string, from: string, to: string) => ({ id, item: LINE, from, to, props: { route: "straight" } })
const subject = (keys: Subject["keys"]): Subject => ({ id: "s", set: "tune", title: "s", request: "", keys })
const read = (items: object[]) => ({ page: testPage(DRAWING, "p", { title: "p", items } as never) as never })

test("答えのキー: 言葉は箱のブロックの文字でも数え、内包は中の形（shapes）で、線は端の形か先祖の言葉で見る", () => {
  const items = [
    {
      id: "vpc",
      item: NEST,
      x: 300,
      y: 40,
      w: 400,
      h: 300,
      props: {},
      blocks: [{ id: "b1", text: "**VPC**" }],
      shapes: [box("app", "アプリ", 40, 80)],
    },
    box("web", "ブラウザ", 20, 120),
    line("l1", "web", "app"),
  ]
  const got = score(
    read(items),
    subject({
      words: ["VPC", "アプリ", "ブラウザ", "キャッシュ"],
      lines: [
        ["ブラウザ", "アプリ"],
        ["ブラウザ", "VPC"],
        ["アプリ", "ブラウザ"],
      ],
      nest: [
        ["アプリ", "VPC"],
        ["ブラウザ", "VPC"],
      ],
    }),
  )
  expect(got.words).toBe(3 / 4)
  expect(got.linesOk).toBe(2 / 3)
  expect(got.nestOk).toBe(1 / 2)
  expect(got.missing).toEqual(["言葉 キャッシュ", "線 アプリ→ブラウザ", "内包 ブラウザ⊂VPC"])
  expect(got.shapes).toBe(3)
  expect(got.lines).toBe(1)
})

test("線の数え方: 交わり・箱の横切り・縁を走る", () => {
  // a→b と c→d が交わり、a→b は真ん中の m を横切る。e→f は g の上の縁に沿って走る
  const items = [
    box("a", "a", 0, 200),
    box("b", "b", 600, 200),
    box("m", "m", 300, 190),
    box("c", "c", 300, 0),
    box("d", "d", 300, 400),
    box("e", "e", 0, 560, 80, 40),
    box("f", "f", 600, 560, 80, 40),
    box("g", "g", 250, 582, 150, 60),
    line("ab", "a", "b"),
    line("cd", "c", "d"),
    line("ef", "e", "f"),
  ]
  const got = score(read(items), subject({ words: [], lines: [], nest: [] }))
  expect(got.crossings).toBe(1)
  expect(got.crossesBox).toBeGreaterThanOrEqual(2) // ab が m を、cd が m を横切る
  expect(got.edgeRuns).toBe(1)
})

test("端の箱の中を通る、ひと続きの所の数（出てまた入ると 2）", () => {
  const r = { x: 0, y: 0, w: 100, h: 60 }
  // 中から出るだけ
  expect(
    insideRuns(
      [
        { x: 50, y: 30 },
        { x: 200, y: 30 },
      ],
      r,
    ),
  ).toBe(1)
  // 上へ出て、右の縁の内側を下りる（見取り図で見た、自分の箱へ戻る線）
  expect(
    insideRuns(
      [
        { x: 50, y: 20 },
        { x: 50, y: -10 },
        { x: 95, y: -10 },
        { x: 95, y: 120 },
      ],
      r,
    ),
  ).toBe(2)
  // 縁に沿って外を走るのは数えない
  expect(
    insideRuns(
      [
        { x: 50, y: 30 },
        { x: 50, y: -10 },
        { x: 101, y: -10 },
        { x: 101, y: 120 },
      ],
      r,
    ),
  ).toBe(1)
})

test("タイプを選ばせたお題: 選んだタイプが合うタイプにあるかと、ページのフィールドの文字の言葉", () => {
  const markdown = {
    page: testPage("@matomezu/markdown:markdown", "m", { title: "記録", text: "出席は田中" } as never) as never,
  }
  const keys = { words: ["田中", "佐藤"], lines: [], nest: [] }
  const fits = score(markdown, { ...subject(keys), types: ["@matomezu/markdown:markdown"] })
  expect(fits.typeOk).toBe(1)
  expect(fits.words).toBe(1 / 2)
  expect(fits.missing).toEqual(["言葉 佐藤"])
  expect(score(markdown, { ...subject(keys), types: ["@matomezu/data:dataset"] }).typeOk).toBe(0)
  expect(score(markdown, subject(keys)).typeOk).toBeUndefined()
})

test("タイプを選ぶお題: item を添えたタイプは、そのタイプのページにその種類の物があって合う。選ばせないお題は typeOk を出さない", () => {
  const DATA = "@matomezu/data:shape-data"
  const numbers: Subject = {
    ...subject({ words: [], lines: [], nest: [] }),
    types: [{ type: DRAWING, item: DATA }, "@matomezu/html:html"],
  }
  const withData = score(read([{ id: "d", item: DATA, x: 0, y: 0, w: 200, h: 100, props: {} }]), numbers)
  expect(withData.typeOk).toBe(1)
  expect(withData.chosen).toBe(`${DRAWING} + ${DATA}`)
  const boxesOnly = score(read([box("a", "1 月", 0, 0)]), numbers)
  expect(boxesOnly.typeOk).toBe(0)
  expect(boxesOnly.chosen).toBe(DRAWING)
  const plain = score(read([box("a", "a", 0, 0)]), subject({ words: [], lines: [], nest: [] }))
  expect(plain.typeOk).toBeUndefined()
  expect(plain.chosen).toBeUndefined()
})

test("答えのキーの言葉は、空白と桁のコンマを除いて比べる", () => {
  const got = score(
    read([box("a", "1月", 0, 0), box("b", "1,500 円", 200, 0)]),
    subject({ words: ["1 月", "1500", "4 月"], lines: [], nest: [] }),
  )
  expect(got.missing).toEqual(["言葉 4 月"])
})
