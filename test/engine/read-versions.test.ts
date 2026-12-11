// 常駐のエンジンが、AI の添えた読んだページの版（Input の versions）で、AI のアクションを断るか

import { expect, test } from "bun:test"
import "../../web/src/engine/engine"
import { NEST_BOX } from "../boxes"
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../lineup"
import { worldRows } from "../support"

const engine = globalThis as unknown as { matomezuPerform(input: string): string }
const NOW = "2026-12-09T00:00:00.000Z"
const UPDATE = "@matomezu/base:page-update"
const MOVE = "@matomezu/paper:item-move"
const AI = { kind: "ai", workroom: "room" }

interface Step {
  action: string
  args: unknown
  on?: unknown
  ids?: string[]
}

// ブック b1（箱 a を 1 つ置いた図面 p1）の世界で、AI がアクションバルク actions を行った結果
function performOn(actions: readonly Step[], more: Record<string, unknown> = {}) {
  const rows = worldRows(
    [
      testBook("b1", "ブック", [
        drawingPage("p1", { items: [{ id: "a", item: NEST_BOX, x: 100, y: 100, props: {} }] }),
      ]),
    ],
    [],
  )
  return JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({ actions: actions.map(a => ({ now: NOW, ...a })), settings: {}, ...rows, actor: AI, ...more }),
    ),
  )
}

const rename = { action: UPDATE, args: { title: "改" }, on: { page: "p1" } }
const move = { action: MOVE, args: { items: ["a"], by: { x: 10, y: 10 } }, on: { page: "p1" } }

test("AI がページの文字を変えるとき、読んだ版を添えていなければ version-needed で断る", () => {
  expect(performOn([move, rename])).toMatchObject({ ok: false, reason: "version-needed", at: 1 })
})

test("添えた版が今の版と同じなら通り、違えば page-changed で断り、読んだ版と今の版を伝える", () => {
  expect(performOn([rename], { versions: { p1: { read: 3, now: 3 } } })).toMatchObject({ ok: true })
  const stale = performOn([rename], { versions: { p1: { read: 2, now: 3 } } })
  expect(stale).toMatchObject({ ok: false, reason: "page-changed", at: 0 })
  expect(stale.detail).toContain("version 2")
  expect(stale.detail).toContain("version 3")
})

test("文字の変わらない書き込み（位置だけ）は、添えなくても通り、添えた版が違えば断る", () => {
  expect(performOn([move])).toMatchObject({ ok: true })
  expect(performOn([move], { versions: { p1: { read: 2, now: 3 } } })).toMatchObject({
    ok: false,
    reason: "page-changed",
  })
})

test("同じバルクの先のアクションが変えたページも、バルクの前の版で照らす", () => {
  expect(performOn([move, rename, move], { versions: { p1: { read: 3, now: 3 } } })).toMatchObject({ ok: true })
})

test("同じバルクで足したページは、版を添えなくても文字を変えられる", () => {
  const added = performOn([
    {
      action: "@matomezu/base:page-add",
      args: { type: "@matomezu/drawing:drawing", title: "新" },
      on: { book: "b1" },
      ids: ["p9"],
    },
    { action: UPDATE, args: { title: "改" }, on: { page: "p9" } },
  ])
  expect(added).toMatchObject({ ok: true })
})

test("利用者のアクションは照らさない", () => {
  expect(performOn([rename], { actor: { kind: "user" } })).toMatchObject({ ok: true })
  expect(performOn([rename], { actor: { kind: "user" }, versions: { p1: { read: 2, now: 3 } } })).toMatchObject({
    ok: true,
  })
})

// ブック b1 に、スライドのバインダ f1（中は s1、バインダ背景は f1-bg に丸 e と文字枠 t）を置いた世界で、AI がアクションバルク actions を行った結果
function performOnBinder(actions: readonly Step[], more: Record<string, unknown> = {}) {
  const binder = testBinder("f1", "束", SLIDE, testPage(SLIDE, "s1", { title: "s1" }))
  const ellipse = { id: "e", x: 0, y: 0, item: "@matomezu/slide:slide-ellipse", w: 40, h: 40, props: {} }
  const text = { id: "t", x: 0, y: 50, item: "@matomezu/slide:slide-text", w: 200, h: 40, props: { text: "社名" } }
  const background = { ...(binder.background as object), slide: [ellipse, text] }
  const rows = worldRows([testBook("b1", "ブック", [{ ...binder, background } as never])], [])
  return JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({ actions: actions.map(a => ({ now: NOW, ...a })), settings: {}, ...rows, actor: AI, ...more }),
    ),
  )
}

const moveEllipse = {
  action: "@matomezu/slide:slide-move",
  args: { item: "e", at: { x: 9, y: 9 } },
  on: { page: "f1-bg" },
}
const removeEllipse = { action: "@matomezu/slide:slide-remove", args: { item: "e" }, on: { page: "f1-bg" } }
const retitle = {
  action: "@matomezu/slide:slide-update",
  args: { item: "t", props: { text: "別の社名" } },
  on: { page: "f1-bg" },
}

test("AI がバインダ背景の形を動かす・消すだけなら版は要らず、文字を変えるときは要る。違えば page-changed で read_background を教える", () => {
  expect(performOnBinder([moveEllipse])).toMatchObject({ ok: true })
  expect(performOnBinder([removeEllipse])).toMatchObject({ ok: true })
  const needed = performOnBinder([retitle])
  expect(needed).toMatchObject({ ok: false, reason: "version-needed" })
  expect(needed.detail).toContain("read_background")
  expect(performOnBinder([retitle], { versions: { "f1-bg": { read: 2, now: 2 } } })).toMatchObject({ ok: true })
  const stale = performOnBinder([moveEllipse], { versions: { "f1-bg": { read: 1, now: 2 } } })
  expect(stale).toMatchObject({ ok: false, reason: "page-changed" })
  expect(stale.detail).toContain("read_background")
})

test("バインダの紙を変えるだけなら、バインダ背景の版は要らない", () => {
  const paper = {
    action: "@matomezu/base:binder-update",
    args: { binder: "f1", orientation: "portrait" },
    on: { book: "b1" },
  }
  expect(performOnBinder([paper])).toMatchObject({ ok: true })
})

// 図面 p1 の背景に文字枠 t を置いた世界で、AI がアクションバルク actions を行った結果
function performOnBackground(actions: readonly Step[], more: Record<string, unknown> = {}) {
  const text = { id: "t", x: 0, y: 0, item: "@matomezu/slide:slide-text", w: 200, h: 40, props: { text: "社名" } }
  const rows = worldRows([testBook("b1", "ブック", [drawingPage("p1", { items: [], slide: [text] } as never)])], [])
  return JSON.parse(
    engine.matomezuPerform(
      JSON.stringify({ actions: actions.map(a => ({ now: NOW, ...a })), settings: {}, ...rows, actor: AI, ...more }),
    ),
  )
}

const moveText = { action: "@matomezu/slide:slide-move", args: { item: "t", at: { x: 5, y: 5 } }, on: { page: "p1" } }
const retext = {
  action: "@matomezu/slide:slide-update",
  args: { item: "t", props: { text: "別の社名" } },
  on: { page: "p1" },
}

test("AI がページの背景の形の文字を変えるときは、読んだ版が要る。動かすだけなら要らない。違えば page-changed で read_background を教える", () => {
  expect(performOnBackground([moveText])).toMatchObject({ ok: true })
  const needed = performOnBackground([retext])
  expect(needed).toMatchObject({ ok: false, reason: "version-needed" })
  expect(needed.detail).toContain("background")
  expect(needed.detail).toContain("read_background")
  expect(performOnBackground([retext], { versions: { p1: { read: 2, now: 2 } } })).toMatchObject({ ok: true })
  const stale = performOnBackground([moveText], { versions: { p1: { read: 1, now: 2 } } })
  expect(stale).toMatchObject({ ok: false, reason: "page-changed" })
  expect(stale.detail).toContain("read_background")
})
