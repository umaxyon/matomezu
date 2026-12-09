// 常駐のエンジンが、AI の添えた読んだページの版（Input の versions）で、AI のアクションを断るか

import { expect, test } from "bun:test"
import "../../web/src/engine/engine"
import { drawingPage, testBook } from "../lineup"
import { worldRows } from "../support"

const engine = globalThis as unknown as { matomezuPerform(input: string): string }
const NOW = "2026-12-09T00:00:00.000Z"
const BOX = "@matomezu/box:shape-nest-box"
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
    [testBook("b1", "ブック", [drawingPage("p1", { items: [{ id: "a", item: BOX, x: 100, y: 100, props: {} }] })])],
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
