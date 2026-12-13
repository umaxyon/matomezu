// 常駐のエンジンが、ブックの外のページ（どのブックにも入っていないページ）の行を受けたときの読み方と、編集ロック・ずらした知らせ・新しく切れた文字の知らせ。
// 外のページは、テストの用意として書庫の表に直に置く（作るアクションは通さない）

import { expect, test } from "bun:test"
import { HOME_ID } from "../../web/src/core/folders"
import "../../web/src/engine/engine"
import { BORN_HIDDEN } from "../../web/src/core/def/page-type"
import type { AnyPage } from "../../web/src/core/schema/book"
import { perform } from "../../web/src/engine/host-perform"
import { BUILTIN, BUILTIN_CONTROL_CENTER } from "../../web/src/plugins"
import { assemble } from "../../web/src/store/plugin"
import { NEST_BOX } from "../boxes"
import { drawingPage, FLOWCHART, testBook, testPage } from "../lineup"
import { unmarked, worldRows } from "../support"

const engine = globalThis as unknown as { matomezuPerform(input: string): string }
const NOW = "2026-11-20T00:00:00.000Z"
const UPDATE = "@matomezu/base:page-update"
const AI = { kind: "ai", workroom: "room" }

interface Step {
  action: string
  args: unknown
  on?: unknown
  ids?: string[]
}

// ブック b1 と、書庫ホームの直下のブックの外のページ outside を置いた状態で、アクションバルク actions を行った結果
function performOn(actions: readonly Step[], more: Record<string, unknown> = {}, outside: readonly AnyPage[] = [x1()]) {
  const rows = worldRows([testBook("b1", "ブック", [drawingPage("p1")])], outside)
  return JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({
        actions: actions.map(a => ({ now: NOW, ...a })),
        settings: {},
        ...rows,
        actor: { kind: "user" },
        ...more,
      }),
    ),
  )
}

// ブックの外のページ x1（箱 a を 1 つ置いた図面）
function x1(): AnyPage {
  return drawingPage("x1", {
    title: "外",
    items: [{ id: "a", item: NEST_BOX, x: 100, y: 100, props: {} }],
  })
}

test("ブックの外のページが在っても、書庫が対象のアクション（フォルダを作る・ブックの名前を変える）を行え、外のページの行は書き直さない", () => {
  const created = performOn([
    { action: "@matomezu/base:folder-create", args: { title: "新", into: HOME_ID }, ids: ["f1"] },
  ])
  expect(created).toMatchObject({ ok: true, created: ["f1"], pages: [] })
  const renamed = performOn([{ action: "@matomezu/base:entry-rename", args: { entry: "b1", title: "改" } }])
  expect(renamed).toMatchObject({ ok: true, books: ["b1"], pages: [] })
})

test("ブックの外のページを変えたら、そのページの行だけを返す（変わったブックは無い）", () => {
  const out = performOn([{ action: UPDATE, args: { title: "改" }, on: { page: "x1" } }])
  expect(out).toMatchObject({ ok: true, books: [], folders: [] })
  expect(out.pages.map((c: { id: string; row: { title: string } }) => [c.id, c.row.title])).toEqual([["x1", "改"]])
})

test("利用者が直しているブックの外のページを、編集ロックで断るアクション（AI のアクション）は変えない（being-edited）", () => {
  const rename = [{ action: UPDATE, args: { title: "改" }, on: { page: "x1" } }]
  expect(performOn(rename, { actor: AI, watched: { x1: ["x1"] } })).toEqual({
    ok: false,
    reason: "being-edited",
    at: 0,
  })
  const read = { x1: { read: 1, now: 1 } } // AI は読んだ版を添えて題を変える
  expect(performOn(rename, { actor: AI, watched: { x1: ["a"] }, versions: read })).toMatchObject({ ok: true })
  expect(performOn(rename, { actor: AI, versions: read })).toMatchObject({ ok: true })
  // 中のアイテムを直していれば、そのアイテムを変えるアクションも断る
  const moved = [
    { action: "@matomezu/paper:item-move", args: { items: ["a"], by: { x: 10, y: 10 } }, on: { page: "x1" } },
  ]
  expect(performOn(moved, { actor: AI, watched: { x1: ["a"] } })).toMatchObject({ ok: false, reason: "being-edited" })
})

test("ブックの外の可変ページの中身をずらしたら、ブックを添えずにページだけを知らせる", () => {
  const out = performOn([{ action: UPDATE, args: { grows: "all" }, on: { page: "x1" } }])
  expect(out).toMatchObject({ ok: true })
  expect(unmarked(out.notice ?? "")).toBe(
    "The contents of a variable page were shifted by whole papers, so every position there changed (page x1 by 1 paper(s) right and 1 down); read_page before using positions.",
  )
})

test("AI の操作で文字が全部は出なくなった物を、直すアクションを添えて知らせる（前から切れていた物と、人の操作では知らせない）", () => {
  const long = "とても長い文字がここに続いていて、この狭い箱の中には決して収まりきらない"
  const page = drawingPage("x1", {
    title: "外",
    items: [
      { id: "a", item: NEST_BOX, x: 100, y: 100, w: 200, h: 200, props: {}, blocks: [{ id: "t", text: long }] },
      { id: "b", item: NEST_BOX, x: 400, y: 100, w: 64, h: 30, props: {}, blocks: [{ id: "u", text: long }] },
    ],
  })
  const shrink = [{ action: "@matomezu/paper:item-resize", args: { item: "a", w: 80, h: 30 }, on: { page: "x1" } }]
  expect(unmarked(performOn(shrink, { actor: AI }, [page]).notice ?? "")).toBe(
    'Some text is no longer shown whole (… or left out), with the actions that show it all (fixes): page x1: [{"id":"a","parts":["t"],"fixes":[{"action":"@matomezu/paper:item-resize","args":{"item":"a","h":190}}]}].',
  )
  expect(performOn(shrink, {}, [page]).notice).toBeUndefined()
})

test("AI の操作で新しく語の途中で折り返した所を、read_page の brokenWords と同じ形で知らせる（前から折れていた所と、人の操作では知らせない）", () => {
  const art = (id: string, x: number, w: number, caption: string) => ({
    id,
    item: "@matomezu/art:shape-person",
    x,
    y: 100,
    w,
    props: { caption },
  })
  const page = drawingPage("x1", {
    title: "外",
    items: [art("a", 100, 200, "人（画面：React・ブラウザ）"), art("b", 400, 135, "ブックを SQLite に保存")],
  })
  const narrow = [{ action: "@matomezu/paper:item-resize", args: { item: "a", w: 149 }, on: { page: "x1" } }]
  expect(unmarked(performOn(narrow, { actor: AI }, [page]).notice ?? "")).toBe(
    'Some text now wraps in the middle of a word (as read_page answers brokenWords): page x1: [{"id":"a","part":"caption","before":"ブラ","after":"ウザ"}].',
  )
  expect(performOn(narrow, {}, [page]).notice).toBeUndefined()
})

test("AI の操作で新しく重なった物を、read_page の overlaps と同じ形で知らせる（前から重なっていた物と、人の操作では知らせない）", () => {
  const SHAPE = "@matomezu/shape:shape-rounded"
  const shape = (id: string, x: number, y: number) => ({ id, item: SHAPE, x, y, w: 80, h: 40, props: {} })
  const straight = (id: string, from: string, to: string) => ({
    id,
    item: "@matomezu/line:connector-line",
    from,
    to,
    props: { route: "straight" },
  })
  const page = testPage(FLOWCHART, "x1", {
    title: "外",
    // l は前から o を横切る。m を l の上へ動かすと、l が m も横切る
    items: [
      shape("a", 0, 100),
      shape("o", 120, 100),
      shape("b", 400, 100),
      shape("m", 260, 300),
      straight("l", "a", "b"),
    ],
  } as never)
  const move = [
    { action: "@matomezu/paper:item-move", args: { items: ["m"], by: { x: 0, y: -200 } }, on: { page: "x1" } },
  ]
  const versions = { x1: { read: 1, now: 1 } } // AI は読んだ版を添えて動かす
  expect(unmarked(performOn(move, { actor: AI, versions }, [page]).notice ?? "")).toBe(
    'Some things now overlap (as read_page answers overlaps): page x1: [{"kind":"crosses-shape","id":"l","over":"m","at":{"x":260,"y":120,"w":80,"h":0}}].',
  )
  expect(performOn(move, {}, [page]).notice).toBeUndefined()
})

test("隠しページで生まれたページは、ずらした知らせにも、文字が全部は出なくなった知らせにも出ない", () => {
  const text = "とても長い文字がここに続いていて、この狭い箱の中には決して収まりきらない"
  const page = drawingPage("p1", {
    grows: "all",
    shift: { x: 1, y: 1 },
    items: [{ id: "a", item: NEST_BOX, x: 1523, y: 894, w: 64, h: 30, props: {}, blocks: [{ id: "t", text }] }],
  })
  const hiding = BUILTIN.map(p =>
    "pageTypes" in p && Array.isArray(p.pageTypes)
      ? { ...p, pageTypes: p.pageTypes.map(t => (t.id === page.type ? { ...t, hideable: BORN_HIDDEN } : t)) }
      : p,
  ) as unknown as typeof BUILTIN
  const duplicated = (plugins: typeof BUILTIN) =>
    perform(assemble(plugins, [], BUILTIN_CONTROL_CENTER), {
      actions: [{ action: "@matomezu/base:page-duplicate", args: { page: "p1" }, on: { book: "b1" }, now: NOW }],
      settings: {},
      ...worldRows([testBook("b1", "ブック", [page])]),
      actor: AI,
    } as never) as { ok: boolean; notice?: string }
  const shown = duplicated(BUILTIN)
  expect(shown.notice).toContain("were shifted by whole papers")
  expect(shown.notice).toContain("no longer shown whole")
  const hidden = duplicated(hiding)
  expect(hidden.ok).toBe(true)
  expect(hidden.notice).toBeUndefined()
})

test("常駐のエンジンは、ブックの外の読めないページ（読めない物のフォルダへ移す前）を書庫に入れない: 宛先にすると no-page、書庫が対象のアクションは木の決まりが破れて見えるので断る", () => {
  const stranger = { ...drawingPage("x1", { title: "外" }), type: "@foo/stamps:board" } as never
  const on = (step: Step) => performOn([step], {}, [stranger])
  expect(on({ action: UPDATE, args: { title: "改" }, on: { page: "x1" } })).toMatchObject({
    ok: false,
    reason: "no-page",
  })
  expect(on({ action: "@matomezu/base:entry-rename", args: { entry: "x1", title: "改" } })).toMatchObject({
    ok: false,
    reason: "refused",
  })
  expect(
    on({ action: "@matomezu/base:folder-create", args: { title: "新", into: HOME_ID }, ids: ["f1"] }),
  ).toMatchObject({
    ok: false,
    reason: "refused",
  })
})

test("常駐のエンジンの断りは、run が添えた画面の文言の鍵（message）も返す（窓が、画面で行ったときと同じ文言を出す）", () => {
  const children = Array.from({ length: 60 }, (_, i) => ({ id: `k${i}`, caption: `子 ${i}` }))
  const tree = testPage("@matomezu/tree:tree", "t1", {
    root: { id: "r", caption: "根", children },
    settings: { "@matomezu/tree:grow": "right" },
  } as never)
  const rows = worldRows([testBook("b1", "ブック", [tree])], [])
  const done = JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({
        actions: [
          { now: NOW, action: UPDATE, args: { settings: { "@matomezu/tree:grow": "down" } }, on: { page: "t1" } },
        ],
        settings: {},
        ...rows,
        actor: { kind: "user" },
      }),
    ),
  )
  expect(done).toMatchObject({ ok: false, reason: "refused", message: "@matomezu/tree:Does not fit on the paper" })
})
